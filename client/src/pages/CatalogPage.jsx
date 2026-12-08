import { useState, useEffect } from 'react';
import { Table, Input, Select, Switch, Button, Tag, Space, InputNumber, Card, message, Modal, Form, Upload, Image } from 'antd';
import {SearchOutlined,ShoppingCartOutlined,PlusOutlined,UploadOutlined,FilePdfOutlined,FileTextOutlined,ThunderboltOutlined,PictureOutlined,DeleteOutlined,ExclamationCircleOutlined,
} from '@ant-design/icons';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';

export default function CatalogPage({ onAddToCart }) {
  const { user } = useAuth();
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(false);

  // Фильтры
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState(null);
  const [onlyPreorder, setOnlyPreorder] = useState(false);

  // Выбранное количество для каждого товара
  const [quantities, setQuantities] = useState({});

  // Модалка добавления товара (для Админа)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [form] = Form.useForm();

  const fetchCatalog = async () => {
    setLoading(true);
    try {
      const [prodRes, catRes] = await Promise.all([
        api.get('/catalog/products', { params: { search, categoryId, onlyPreorder } }),
        api.get('/catalog/categories'),
      ]);
      setProducts(prodRes.data.products);
      setCategories(catRes.data.categories);

      const initialQty = {};
      prodRes.data.products.forEach((p) => {
        initialQty[p.id] = p.minOrderQty;
      });
      setQuantities((prev) => ({ ...initialQty, ...prev }));
    } catch {
      message.error('Не удалось загрузить каталог');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCatalog();
  }, [search, categoryId, onlyPreorder, user?.dealerTier, user?.isVerified]);

  const handleSeed = async () => {
    try {
      await api.post('/catalog/seed');
      message.success('Тестовое оборудование добавлено!');
      fetchCatalog();
    } catch (err) {
      message.warning(err.response?.data?.error || 'Ошибка');
    }
  };

  // Автозаполнение названия и описания из PDF / TXT файла через запрос на сервер
  const handleAutoFillFromFile = async (file) => {
    const formData = new FormData();
    formData.append('file', file);
    try {
      message.loading({ content: 'Читаем характеристики из файла...', key: 'parse' });
      const { data } = await api.post('/catalog/parse-spec', formData);
      form.setFieldsValue({
        title: form.getFieldValue('title') || data.suggestedTitle,
        description: data.description,
      });
      message.success({ content: 'Описание автоматически заполнено из файла!', key: 'parse' });
    } catch (err) {
      message.error({ content: err.response?.data?.error || 'Не удалось прочитать файл', key: 'parse' });
    }
    return false;
  };

  const handleCreateProduct = async (values) => {
    try {
      const formData = new FormData();
      Object.keys(values).forEach((key) => {
        if (key !== 'image' && key !== 'specPdf' && values[key] !== undefined) {
          formData.append(key, values[key]);
        }
      });
      if (values.image?.[0]?.originFileObj) {
        formData.append('image', values.image[0].originFileObj);
      }
      if (values.specPdf?.[0]?.originFileObj) {
        formData.append('specPdf', values.specPdf[0].originFileObj);
      }

      await api.post('/catalog/products', formData);
      message.success('Оборудование добавлено в каталог');
      setIsModalOpen(false);
      form.resetFields();
      fetchCatalog();
    } catch (err) {
      message.error(err.response?.data?.error || 'Ошибка создания товара');
    }
  };

  const confirmDeleteProduct = (record) => {
    Modal.confirm({
      title: 'Подтверждение удаления оборудования',
      icon: <ExclamationCircleOutlined style={{ color: '#ff4d4f' }} />,
      content: (
        <div>
          Вы действительно хотите удалить позицию <b>{record.sku} — {record.title}</b> из каталога?
          <div style={{ color: '#888', fontSize: 12, marginTop: 6 }}>
            Это действие необратимо. Прикреплённые файлы (фото и PDF) также будут удалены.
          </div>
        </div>
      ),
      okText: 'Да, удалить',
      okType: 'danger',
      cancelText: 'Отмена',
      onOk: async () => {
        try {
          await api.delete(`/catalog/products/${record.id}`);
          message.success('Позиция удалена из каталога');
          fetchCatalog();
        } catch (err) {
          message.error(err.response?.data?.error || 'Не удалось удалить позицию');
        }
      },
    });
  };

  const columns = [
    {
      title: 'Фото',
      dataIndex: 'imageUrl',
      key: 'imageUrl',
      width: 75,
      render: (url) =>
        url ? (
          <Image
            src={`http://localhost:5000${url}`}
            width={50}
            height={50}
            style={{ objectFit: 'cover', borderRadius: 6 }}
          />
        ) : (
          <div style={{ width: 50, height: 50, background: '#f5f5f5', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#bfbfbf' }}>
            <PictureOutlined />
          </div>
        ),
    },
    {
      title: 'Артикул (SKU)',
      dataIndex: 'sku',
      key: 'sku',
      width: 140,
      render: (sku) => <Tag color="geekblue" style={{ fontWeight: 600 }}>{sku}</Tag>,
    },
    {
      title: 'Наименование оборудования',
      dataIndex: 'title',
      key: 'title',
      render: (title, record) => (
        <div>
          <div style={{ fontWeight: 600, fontSize: 15 }}>{title}</div>
          <div style={{ color: '#666', fontSize: 12 }}>{record.description}</div>
          <Space style={{ marginTop: 4 }}>
            <Tag>{record.category?.name}</Tag>
            {record.specPdfUrl && (
              <a href={`http://localhost:5000${record.specPdfUrl}`} target="_blank" rel="noreferrer">
                <Tag icon={<FilePdfOutlined />} color="red">Спецификация PDF</Tag>
              </a>
            )}
          </Space>
        </div>
      ),
    },
    {
      title: 'Наличие и Срок',
      key: 'stock',
      width: 200,
      render: (_, record) => {
        const reqQty = quantities[record.id] || record.minOrderQty;
        const isPreorder = record.stockQty === 0 || reqQty > record.stockQty;
        return (
          <div>
            {record.stockQty > 0 ? (
              <Tag color="success">На складе: {record.stockQty} шт.</Tag>
            ) : (
              <Tag color="warning">Под заказ с завода</Tag>
            )}
            <div style={{ fontSize: 12, color: '#888', marginTop: 4 }}>
              {isPreorder
                ? `Поставка (Предзаказ): ~${record.leadTimeDays} дн.`
                : 'Отгрузка со склада: 1–2 дня'}
            </div>
          </div>
        );
      },
    },
    {
      title: 'Базовая цена',
      dataIndex: 'basePrice',
      key: 'basePrice',
      width: 140,
      render: (price) => <span style={{ color: '#888', textDecoration: user.isVerified ? 'line-through' : 'none' }}>{price.toLocaleString('ru-RU')} ₽</span>,
    },
    {
      title: 'Ваша дилерская цена',
      key: 'dealerPrice',
      width: 170,
      render: (_, record) =>
        record.dealerPrice ? (
          <div>
            <span style={{ fontWeight: 700, fontSize: 16, color: '#1677ff' }}>
              {record.dealerPrice.toLocaleString('ru-RU')} ₽
            </span>
            <Tag color="green" style={{ marginLeft: 8 }}>-{record.discountPercent}%</Tag>
          </div>
        ) : (
          <Tag color="default">Доступно после проверки ИНН</Tag>
        ),
    },
    {
      title: 'Заказ / Предзаказ',
      key: 'action',
      width: 240,
      render: (_, record) => {
        const qty = quantities[record.id] || record.minOrderQty;
        const isPreorder = record.stockQty === 0 || qty > record.stockQty;

        return (
          <Space orientation="vertical" size={4} style={{ width: '100%' }}>
            <Space>
              <InputNumber
                min={record.minOrderQty}
                value={qty}
                onChange={(val) => setQuantities({ ...quantities, [record.id]: val || record.minOrderQty })}
                style={{ width: 80 }}
                disabled={!user.isVerified}
              />
              <Button
                type={isPreorder ? 'default' : 'primary'}
                style={isPreorder ? { borderColor: '#faad14', color: '#d48806' } : {}}
                icon={<ShoppingCartOutlined />}
                disabled={!user.isVerified}
                onClick={() => onAddToCart(record, qty)}
              >
                {isPreorder ? 'В предзаказ' : 'В заказ'}
              </Button>
            </Space>
            <span style={{ fontSize: 11, color: '#999' }}>Мин. партия (MOQ): {record.minOrderQty} шт.</span>
          </Space>
        );
      },
    },
    ...(user.role === 'ADMIN'
      ? [
          {
            title: 'Управление',
            key: 'adminAction',
            width: 110,
            render: (_, record) => (
              <Button
                danger
                size="small"
                icon={<DeleteOutlined />}
                onClick={() => confirmDeleteProduct(record)}
              >
                Удалить
              </Button>
            ),
          },
        ]
      : []),
  ];

  return (
    <Card>
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16, marginBottom: 20 }}>
        <Space wrap>
          <Input
            placeholder="Поиск по артикулу (SKU) или названию..."
            prefix={<SearchOutlined />}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: 300 }}
            allowClear
          />
          <Select
            placeholder="Все категории"
            allowClear
            style={{ width: 220 }}
            value={categoryId}
            onChange={(val) => setCategoryId(val)}
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
          />
          <Space>
            <Switch checked={onlyPreorder} onChange={setOnlyPreorder} />
            <span>Только позиции под предзаказ</span>
          </Space>
        </Space>

        {user.role === 'ADMIN' && (
          <Space>
            {products.length === 0 && (
              <Button icon={<ThunderboltOutlined />} onClick={handleSeed}>
                Загрузить демо-оборудование (1 клик)
              </Button>
            )}
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setIsModalOpen(true)}>
              Добавить оборудование
            </Button>
          </Space>
        )}
      </div>

      <Table
        rowKey="id"
        columns={columns}
        dataSource={products}
        loading={loading}
        pagination={{ pageSize: 10 }}
        bordered
      />

      <Modal
        title="Добавление оборудования в оптовый каталог"
        open={isModalOpen}
        onCancel={() => setIsModalOpen(false)}
        footer={null}
      >
        <Form form={form} layout="vertical" onFinish={handleCreateProduct}>
          <Form.Item label="Автозаполнение описания из файла (PDF, TXT, MD)">
            <Upload beforeUpload={handleAutoFillFromFile} maxCount={1} accept=".pdf,.txt,.md">
              <Button type="dashed" icon={<FileTextOutlined />} block>
                Загрузить файл и заполнить описание
              </Button>
            </Upload>
          </Form.Item>
          <Form.Item name="sku" label="Артикул (SKU)" rules={[{ required: true }]}>
            <Input placeholder="Например: SRV-1U-PRO" />
          </Form.Item>
          <Form.Item name="title" label="Наименование" rules={[{ required: true }]}>
            <Input placeholder="Сервер 1U..." />
          </Form.Item>
          <Form.Item name="categoryId" label="Категория" rules={[{ required: true }]}>
            <Select options={categories.map((c) => ({ value: c.id, label: c.name }))} />
          </Form.Item>
          <Form.Item name="description" label="Техническое описание" rules={[{ required: true }]}>
            <Input.TextArea rows={3} />
          </Form.Item>
          <Space>
            <Form.Item name="basePrice" label="Базовая цена (₽)" rules={[{ required: true }]}>
              <InputNumber min={1} style={{ width: 140 }} />
            </Form.Item>
            <Form.Item name="minOrderQty" label="Мин. партия (шт)" initialValue={1} rules={[{ required: true }]}>
              <InputNumber min={1} style={{ width: 140 }} />
            </Form.Item>
          </Space>
          <Space>
            <Form.Item name="stockQty" label="Остаток на складе" initialValue={0} rules={[{ required: true }]}>
              <InputNumber min={0} style={{ width: 140 }} />
            </Form.Item>
            <Form.Item name="leadTimeDays" label="Срок предзаказа (дн)" initialValue={14} rules={[{ required: true }]}>
              <InputNumber min={1} style={{ width: 140 }} />
            </Form.Item>
          </Space>
          <Form.Item name="image" label="Фотография оборудования" valuePropName="fileList" getValueFromEvent={(e) => e?.fileList}>
            <Upload beforeUpload={() => false} maxCount={1} accept="image/*">
              <Button icon={<UploadOutlined />}>Выбрать фото</Button>
            </Upload>
          </Form.Item>
          <Form.Item name="specPdf" label="PDF-спецификация (необязательно)" valuePropName="fileList" getValueFromEvent={(e) => e?.fileList}>
            <Upload beforeUpload={() => false} maxCount={1} accept=".pdf">
              <Button icon={<UploadOutlined />}>Выбрать PDF</Button>
            </Upload>
          </Form.Item>
          <Button type="primary" htmlType="submit" block>Сохранить</Button>
        </Form>
      </Modal>
    </Card>
  );
}