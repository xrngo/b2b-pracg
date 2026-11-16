import { useState, useEffect } from 'react';
import { Card, Table, Tag, Typography, Descriptions, Space, Button, Modal, Steps } from 'antd';
import { FileTextOutlined, ClockCircleOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';

const { Title, Text } = Typography;

const STATUS_MAP = {
  PENDING: { label: 'На согласовании у менеджера', color: 'processing', step: 0 },
  APPROVED: { label: 'Согласован / Ждет оплаты', color: 'warning', step: 1 },
  IN_PRODUCTION: { label: 'В производстве / В пути с завода', color: 'purple', step: 2 },
  READY: { label: 'Прибыл на склад (Готов к отгрузке)', color: 'cyan', step: 3 },
  COMPLETED: { label: 'Отгружен дилеру', color: 'success', step: 4 },
  CANCELLED: { label: 'Отменен', color: 'error', step: 0 },
};

export default function CabinetPage() {
  const { user } = useAuth();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState(null);

  const fetchMyOrders = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/orders/my');
      setOrders(data.orders);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMyOrders();
  }, []);

  const columns = [
    {
      title: '№ Заявки',
      dataIndex: 'id',
      render: (id) => <b>#{id}</b>,
    },
    {
      title: 'Тип заявки',
      dataIndex: 'orderType',
      render: (type) =>
        type === 'PREORDER' ? (
          <Tag icon={<ClockCircleOutlined />} color="orange">ПРЕДЗАКАЗ (Под поставку)</Tag>
        ) : (
          <Tag icon={<CheckCircleOutlined />} color="green">Отгрузка со склада</Tag>
        ),
    },
    {
      title: 'Статус выполнения',
      dataIndex: 'status',
      render: (status) => {
        const s = STATUS_MAP[status] || STATUS_MAP.PENDING;
        return <Tag color={s.color}>{s.label}</Tag>;
      },
    },
    {
      title: 'Позиции',
      key: 'items',
      render: (_, record) => (
        <div style={{ fontSize: 13 }}>
          {record.items.map((item) => (
            <div key={item.id}>
              • {item.product?.sku} — {item.quantity} шт. × {item.priceAtOrder.toLocaleString('ru-RU')} ₽
            </div>
          ))}
        </div>
      ),
    },
    {
      title: 'Ориентировочная поставка',
      dataIndex: 'estimatedDeliveryDate',
      render: (date, record) =>
        record.orderType === 'PREORDER' && date
          ? new Date(date).toLocaleDateString('ru-RU')
          : 'Со склада (1–2 дня)',
    },
    {
      title: 'Сумма (с НДС)',
      dataIndex: 'totalAmount',
      render: (sum) => <b>{sum.toLocaleString('ru-RU')} ₽</b>,
    },
    {
      title: 'Документы',
      key: 'docs',
      render: (_, record) => (
        <Button size="small" icon={<FileTextOutlined />} onClick={() => setSelectedOrder(record)}>
          Счет и детали
        </Button>
      ),
    },
  ];

  return (
    <Space orientation="vertical" size="large" style={{ width: '100%' }}>
      <Card title="Карточка партнера (Личный кабинет дилера)">
        <Descriptions bordered column={{ xs: 1, sm: 2, md: 3 }}>
          <Descriptions.Item label="Организация"><b>{user.companyName}</b></Descriptions.Item>
          <Descriptions.Item label="ИНН">{user.inn}</Descriptions.Item>
          <Descriptions.Item label="Контактный телефон">{user.phone}</Descriptions.Item>
          <Descriptions.Item label="Email">{user.email}</Descriptions.Item>
          <Descriptions.Item label="Дилерский уровень">{user.dealerTier}</Descriptions.Item>
          <Descriptions.Item label="Статус договора">
            {user.isVerified ? <Tag color="success">Договор активен</Tag> : <Tag color="warning">Проверка реквизитов</Tag>}
          </Descriptions.Item>
        </Descriptions>
      </Card>

      <Card title="Мои заказы и предзаказы оборудования">
        <Table rowKey="id" columns={columns} dataSource={orders} loading={loading} bordered />
      </Card>

      <Modal
        title={`Счет-спецификация по заявке #${selectedOrder?.id}`}
        open={!!selectedOrder}
        onCancel={() => setSelectedOrder(null)}
        width={720}
        footer={[
          <Button key="print" type="primary" onClick={() => window.print()}>
            Печать / Сохранить в PDF
          </Button>,
          <Button key="close" onClick={() => setSelectedOrder(null)}>
            Закрыть
          </Button>,
        ]}
      >
        {selectedOrder && (
          <div>
            <Steps
              size="small"
              current={STATUS_MAP[selectedOrder.status]?.step || 0}
              style={{ marginBottom: 24 }}
              items={[
                { title: 'Заявка' },
                { title: 'Согласовано' },
                { title: 'В поставке' },
                { title: 'На складе' },
                { title: 'Отгружено' },
              ]}
            />
            <p><b>Поставщик:</b> ООО «Б2Б Промышленные Системы» (ИНН 7700000001)</p>
            <p><b>Покупатель (Дилер):</b> {user.companyName} (ИНН {user.inn})</p>
            <p><b>Тип заявки:</b> {selectedOrder.orderType === 'PREORDER' ? 'Предзаказ на поставку с завода' : 'Отгрузка со склада'}</p>
            {selectedOrder.comment && <p><b>Комментарий дилера:</b> {selectedOrder.comment}</p>}
            <Table
              pagination={false}
              size="small"
              bordered
              rowKey="id"
              dataSource={selectedOrder.items}
              columns={[
                { title: 'Артикул', render: (_, i) => i.product?.sku },
                { title: 'Оборудование', render: (_, i) => i.product?.title },
                { title: 'Кол-во', dataIndex: 'quantity' },
                { title: 'Цена со скидкой', render: (_, i) => `${i.priceAtOrder.toLocaleString('ru-RU')} ₽` },
                { title: 'Сумма', render: (_, i) => `${(i.quantity * i.priceAtOrder).toLocaleString('ru-RU')} ₽` },
              ]}
            />
            <Title level={4} style={{ textAlign: 'right', marginTop: 16 }}>
              Итого к оплате: {selectedOrder.totalAmount.toLocaleString('ru-RU')} ₽
            </Title>
          </div>
        )}
      </Modal>
    </Space>
  );
}