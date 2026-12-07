import { useState, useEffect } from 'react';
import { Card, Tabs, Table, Select, Switch, Tag, message } from 'antd';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';

const PAYMENT_LABELS = {
  INVOICE_VAT: 'Безналичный с НДС',
  SBP: 'СБП (QR-код)',
  BANK_CARD: 'Банковская карта',
  CASH_ON_DELIVERY: 'Наличные при получении',
  PREPAY_50: 'Предоплата 50%',
};

const DELIVERY_LABELS = {
  DELIVERY_TC: 'Транспортная компания',
  CDEK: 'СДЭК',
  COURIER_CITY: 'Курьер по городу',
  PICKUP: 'Самовывоз',
  EXPRESS_DATACENTER: 'Экспресс в ЦОД',
};

export default function AdminPage() {
  const { user, refreshUser } = useAuth();
  const [orders, setOrders] = useState([]);
  const [dealers, setDealers] = useState([]);
  const [loading, setLoading] = useState(false);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [ordRes, dealRes] = await Promise.all([
        api.get('/orders/all'),
        api.get('/orders/dealers'),
      ]);
      setOrders(ordRes.data.orders);
      setDealers(dealRes.data.dealers);
    } catch {
      message.error('Нет доступа или ошибка загрузки данных');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleStatusChange = async (orderId, status) => {
    await api.patch(`/orders/${orderId}/status`, { status });
    message.success(`Статус заявки #${orderId} обновлен`);
    fetchData();
  };

  const handleDealerUpdate = async (dealerId, payload) => {
    await api.patch(`/orders/dealers/${dealerId}`, payload);
    message.success('Данные дилера обновлены');
    fetchData();
    if (user && user.id === dealerId) {
      refreshUser();
    }
  };

  const orderColumns = [
    { title: '№', dataIndex: 'id', render: (id) => <b>#{id}</b> },
    {
      title: 'Дилер',
      key: 'dealer',
      render: (_, r) => (
        <div>
          <b>{r.user?.companyName}</b>
          <div style={{ fontSize: 12, color: '#666' }}>ИНН: {r.user?.inn} | {r.user?.phone}</div>
        </div>
      ),
    },
    {
      title: 'Тип и Логистика',
      key: 'type',
      render: (_, r) => (
        <div>
          {r.orderType === 'PREORDER' ? <Tag color="orange">ПРЕДЗАКАЗ</Tag> : <Tag color="green">СО СКЛАДА</Tag>}
          <div style={{ fontSize: 11, color: '#666', marginTop: 4 }}>
            Оплата: {PAYMENT_LABELS[r.paymentMethod] || r.paymentMethod}
          </div>
          <div style={{ fontSize: 11, color: '#666' }}>
            Доставка: {DELIVERY_LABELS[r.deliveryMethod] || r.deliveryMethod}
          </div>
        </div>
      ),
    },
    {
      title: 'Состав заявки',
      key: 'items',
      render: (_, r) => r.items.map((i) => <div key={i.id}>{i.product?.sku} × {i.quantity} шт.</div>),
    },
    {
      title: 'Сумма',
      dataIndex: 'totalAmount',
      render: (s) => <b>{s.toLocaleString('ru-RU')} ₽</b>,
    },
    {
      title: 'Управление статусом',
      key: 'status',
      render: (_, r) => (
        <Select
          value={r.status}
          style={{ width: 200 }}
          onChange={(val) => handleStatusChange(r.id, val)}
          options={[
            { value: 'PENDING', label: 'На согласовании' },
            { value: 'APPROVED', label: 'Согласован (Ждет оплаты)' },
            { value: 'IN_PRODUCTION', label: 'В производстве / В пути' },
            { value: 'READY', label: 'Прибыл на склад' },
            { value: 'COMPLETED', label: 'Отгружен дилеру' },
            { value: 'CANCELLED', label: 'Отменен' },
          ]}
        />
      ),
    },
  ];

  const dealerColumns = [
    { title: 'Компания', dataIndex: 'companyName', render: (t) => <b>{t}</b> },
    { title: 'ИНН', dataIndex: 'inn' },
    { title: 'Email / Телефон', render: (_, r) => `${r.email} / ${r.phone}` },
    {
      title: 'Уровень скидки',
      key: 'tier',
      render: (_, r) => (
        <Select
          value={r.dealerTier}
          style={{ width: 170 }}
          onChange={(val) => handleDealerUpdate(r.id, { dealerTier: val })}
          options={[
            { value: 'BRONZE', label: 'BRONZE (-5%)' },
            { value: 'SILVER', label: 'SILVER (-10%)' },
            { value: 'GOLD', label: 'GOLD (-15%)' },
          ]}
        />
      ),
    },
    {
      title: 'Подтвержден (Доступ к ценам)',
      key: 'verified',
      render: (_, r) => (
        <Switch
          checked={r.isVerified}
          onChange={(val) => handleDealerUpdate(r.id, { isVerified: val })}
          checkedChildren="Да"
          unCheckedChildren="На проверке"
        />
      ),
    },
  ];

  return (
    <Card>
      <Tabs
        items={[
          {
            key: 'orders',
            label: `Все заказы и предзаказы (${orders.length})`,
            children: <Table rowKey="id" columns={orderColumns} dataSource={orders} loading={loading} bordered />,
          },
          {
            key: 'dealers',
            label: `Управление дилерами (${dealers.length})`,
            children: <Table rowKey="id" columns={dealerColumns} dataSource={dealers} loading={loading} bordered />,
          },
        ]}
      />
    </Card>
  );
}