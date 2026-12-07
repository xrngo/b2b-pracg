import { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { Layout, Menu, Button, Tag, Space, Typography, Spin, Alert, List, Input, Select, Drawer, message } from 'antd';
import {
  LogoutOutlined,
  CrownOutlined,
  ShoppingCartOutlined,
  AppstoreOutlined,
  UserOutlined,
  SettingOutlined,
  DeleteOutlined,
} from '@ant-design/icons';
import { AuthProvider, useAuth } from './context/AuthContext';
import { api } from './api';
import AuthPage from './pages/AuthPage';
import CatalogPage from './pages/CatalogPage';
import CabinetPage from './pages/CabinetPage';
import AdminPage from './pages/AdminPage';

const { Header, Content } = Layout;
const { Text, Title } = Typography;

const TIER_LABELS = {
  BRONZE: { label: 'Базовый (-5%)', color: 'default' },
  SILVER: { label: 'Серебряный (-10%)', color: 'blue' },
  GOLD: { label: 'Золотой (-15%)', color: 'gold' },
};

function PortalLayout() {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [cart, setCart] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [comment, setComment] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('INVOICE_VAT');
  const [deliveryMethod, setDeliveryMethod] = useState('DELIVERY_TC');
  const [submitting, setSubmitting] = useState(false);

  const isCartPreorder = cart.some((i) => i.product.stockQty === 0 || i.quantity > i.product.stockQty);
  const cartTotal = cart.reduce((sum, i) => sum + (i.product.dealerPrice || i.product.basePrice) * i.quantity, 0);

  // Автоматически переключаем оплату на предоплату, если корзина стала предзаказом
  useEffect(() => {
    if (isCartPreorder && !['PREPAY_50', 'INVOICE_VAT'].includes(paymentMethod)) {
      setPaymentMethod('PREPAY_50');
    }
  }, [isCartPreorder, paymentMethod]);

  if (loading) {
    return <div style={{ display: 'flex', height: '100vh', alignItems: 'center', justifyContent: 'center' }}><Spin size="large" /></div>;
  }

  if (!user) {
    return <Navigate to="/auth" replace />;
  }

  const handleAddToCart = (product, quantity) => {
    setCart((prev) => {
      const exists = prev.find((i) => i.product.id === product.id);
      if (exists) {
        return prev.map((i) => (i.product.id === product.id ? { ...i, quantity: i.quantity + quantity } : i));
      }
      return [...prev, { product, quantity }];
    });
    message.success(`${product.sku} (${quantity} шт.) добавлен в заявку`);
  };

  const handleRemoveFromCart = (productId) => {
    setCart((prev) => prev.filter((i) => i.product.id !== productId));
  };

  const handleSubmitOrder = async () => {
    setSubmitting(true);
    try {
      const payload = {
        comment,
        paymentMethod,
        deliveryMethod,
        items: cart.map((i) => ({ productId: i.product.id, quantity: i.quantity })),
      };
      const { data } = await api.post('/orders', payload);
      message.success(
        data.order.orderType === 'PREORDER'
          ? `Предзаказ #${data.order.id} успешно отправлен на согласование!`
          : `Заказ со склада #${data.order.id} успешно оформлен!`
      );
      setCart([]);
      setComment('');
      setCartOpen(false);
      navigate('/cabinet');
    } catch (err) {
      message.error(err.response?.data?.error || 'Ошибка оформления заявки');
    } finally {
      setSubmitting(false);
    }
  };

  const tierInfo = TIER_LABELS[user.dealerTier] || TIER_LABELS.BRONZE;

  const menuItems = [
    { key: '/', icon: <AppstoreOutlined />, label: 'Оптовый каталог' },
    { key: '/cabinet', icon: <UserOutlined />, label: 'Личный кабинет' },
    ...(user.role === 'ADMIN' ? [{ key: '/admin', icon: <SettingOutlined />, label: 'Панель поставщика' }] : []),
  ];

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#001529', padding: '0 24px' }}>
        <Space size="large">
          <Title level={4} style={{ color: '#fff', margin: 0, letterSpacing: 0.5 }}>B2B Портал</Title>
          <Menu
            theme="dark"
            mode="horizontal"
            selectedKeys={[location.pathname]}
            items={menuItems}
            onClick={({ key }) => navigate(key)}
            style={{ background: 'transparent', borderBottom: 'none', minWidth: 380 }}
          />
        </Space>

        <Space size="middle">
          <Tag icon={<CrownOutlined />} color={tierInfo.color} style={{ margin: 0, padding: '4px 10px', fontSize: 13 }}>
            {user.role === 'ADMIN' ? 'Администратор' : `${user.companyName} (${tierInfo.label})`}
          </Tag>

          <Button type="primary" icon={<ShoppingCartOutlined />} onClick={() => setCartOpen(true)}>
            Заявка {cart.length > 0 && <span style={{ marginLeft: 6, background: 'rgba(255,255,255,0.2)', padding: '1px 6px', borderRadius: 10, fontSize: 12 }}>{cart.reduce((s, i) => s + i.quantity, 0)}</span>}
          </Button>

          <Button type="text" icon={<LogoutOutlined />} onClick={logout} title="Выйти" style={{ color: 'rgba(255,255,255,0.65)' }} />
        </Space>
      </Header>

      <Content style={{ padding: '24px 48px' }}>
        {!user.isVerified && user.role !== 'ADMIN' && (
          <Alert
            message="Ваша компания находится на проверке у менеджера"
            description="После подтверждения реквизитов (ИНН) вам откроются персональные оптовые цены и оформление предзаказов."
            type="warning"
            showIcon
            style={{ marginBottom: 24 }}
          />
        )}

        <Routes>
          <Route path="/" element={<CatalogPage onAddToCart={handleAddToCart} user={user} />} />
          <Route path="/cabinet" element={<CabinetPage />} />
          <Route path="/admin" element={<AdminPage />} />
        </Routes>
      </Content>

      <Drawer
        title="Формирование оптовой заявки / предзаказа"
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        width={480}
        styles={{
          body: { paddingBottom: 80 },
        }}
      >
        {cart.length === 0 ? (
          <Text type="secondary">В заявке пока нет оборудования. Добавьте позиции из каталога.</Text>
        ) : (
          <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
            <Alert
              type={isCartPreorder ? 'warning' : 'success'}
              showIcon
              message={
                isCartPreorder
                  ? 'Заявка будет оформлена как ПРЕДЗАКАЗ (есть позиции под заказ с завода)'
                  : 'Все позиции в наличии — быстрая отгрузка со склада'
              }
            />
            <List
              bordered
              dataSource={cart}
              renderItem={(item) => (
                <List.Item
                  actions={[
                    <Button
                      key="del"
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => handleRemoveFromCart(item.product.id)}
                    />,
                  ]}
                >
                  <List.Item.Meta
                    title={`${item.product.sku} — ${item.product.title}`}
                    description={`${item.quantity} шт. × ${(item.product.dealerPrice || item.product.basePrice).toLocaleString('ru-RU')} ₽`}
                  />
                </List.Item>
              )}
            />

            <div>
              <Text strong>Способ оплаты:</Text>
              <Select
                value={paymentMethod}
                onChange={setPaymentMethod}
                style={{ width: '100%', marginTop: 4 }}
                options={[
                  { value: 'PREPAY_50', label: 'Предоплата 50% / 50% перед отгрузкой' },
                  { value: 'INVOICE_VAT', label: 'Безналичный расчет с НДС (100% предоплата по счёту)' },
                  {
                    value: 'SBP',
                    label: 'Система быстрых платежей (СБП по QR-коду)',
                    disabled: isCartPreorder,
                  },
                  {
                    value: 'BANK_CARD',
                    label: 'Банковская карта (корпоративная / онлайн)',
                    disabled: isCartPreorder,
                  },
                  {
                    value: 'CASH_ON_DELIVERY',
                    label: 'Наличными при получении на складе / курьеру',
                    disabled: isCartPreorder,
                  },
                ]}
              />
              {isCartPreorder && (
                <Text type="warning" style={{ fontSize: 12, display: 'block', marginTop: 4 }}>
                  Для товаров под предзаказ доступна только предоплата (аванс 50% или 100% по счёту).
                </Text>
              )}
            </div>

            <div>
              <Text strong>Способ доставки:</Text>
              <Select
                value={deliveryMethod}
                onChange={setDeliveryMethod}
                style={{ width: '100%', marginTop: 4 }}
                options={[
                  { value: 'DELIVERY_TC', label: 'Транспортная компания по РФ (Деловые Линии, ПЭК)' },
                  { value: 'CDEK', label: 'Курьерская служба СДЭК (до двери или ПВЗ)' },
                  { value: 'COURIER_CITY', label: 'Курьерская доставка по городу в день заказа' },
                  { value: 'PICKUP', label: 'Самовывоз с центрального склада' },
                  { value: 'EXPRESS_DATACENTER', label: 'Экспресс-доставка в ЦОД силами поставщика' },
                ]}
              />
            </div>

            <Input.TextArea
              rows={2}
              placeholder="Комментарий к заявке (реквизиты объекта, транспортная компания)"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
            <Title level={4} style={{ margin: 0 }}>
              Итого: {cartTotal.toLocaleString('ru-RU')} ₽
            </Title>
            <Button type="primary" size="large" block loading={submitting} onClick={handleSubmitOrder}>
              {isCartPreorder ? 'Отправить предзаказ на согласование' : 'Оформить заказ со склада'}
            </Button>
          </Space>
        )}
      </Drawer>
    </Layout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/*" element={<PortalLayout />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}