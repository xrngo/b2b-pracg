const express = require('express');
const { z } = require('zod');
const prisma = require('../prisma');
const { requireAuth, requireAdmin } = require('../middleware/authMiddleware');

const router = express.Router();

const TIER_DISCOUNTS = {
  BRONZE: 0.05,
  SILVER: 0.10,
  GOLD: 0.15,
};

// 1. Оформление заказа или предзаказа (Только подтвержденный дилер)
router.post('/', requireAuth, async (req, res) => {
  try {
    if (!req.user.isVerified) {
      return res.status(403).json({ error: 'Ваш аккаунт еще на проверке. Оформление заказов временно недоступно.' });
    }

    const schema = z.object({
      comment: z.string().optional(),
      paymentMethod: z.string().min(1),
      deliveryMethod: z.string().min(1),
      items: z.array(
        z.object({
          productId: z.number().int().positive(),
          quantity: z.number().int().positive(),
        })
      ).min(1, 'Корзина пуста'),
    });

    const { items, comment, paymentMethod, deliveryMethod } = schema.parse(req.body);

    const discount = TIER_DISCOUNTS[req.user.dealerTier] || 0.05;

    // Получаем актуальные данные о товарах из БД
    const productIds = items.map((i) => i.productId);
    const dbProducts = await prisma.product.findMany({
      where: { id: { in: productIds } },
    });

    let isPreorder = false;
    let maxLeadTimeDays = 0;
    let totalAmount = 0;
    const orderItemsData = [];

    for (const item of items) {
      const product = dbProducts.find((p) => p.id === item.productId);
      if (!product) {
        return res.status(400).json({ error: `Товар с ID ${item.productId} не найден` });
      }
      if (item.quantity < product.minOrderQty) {
        return res.status(400).json({
          error: `Минимальная партия для "${product.title}" — ${product.minOrderQty} шт.`,
        });
      }

      // Если товара нет на складе или запрашивают больше остатка — вся заявка идет как ПРЕДЗАКАЗ
      if (product.stockQty === 0 || item.quantity > product.stockQty) {
        isPreorder = true;
        if (product.leadTimeDays > maxLeadTimeDays) {
          maxLeadTimeDays = product.leadTimeDays;
        }
      }

      const dealerPrice = Math.round(product.basePrice * (1 - discount));
      totalAmount += dealerPrice * item.quantity;

      orderItemsData.push({
        productId: product.id,
        quantity: item.quantity,
        priceAtOrder: dealerPrice,
      });
    }

    // Проверка способа оплаты для предзаказа
    const PREORDER_ALLOWED_PAYMENTS = ['PREPAY_50', 'INVOICE_VAT'];
    if (isPreorder && !PREORDER_ALLOWED_PAYMENTS.includes(paymentMethod)) {
      return res.status(400).json({
        error: 'Позиции под предзаказ оформляются только по предоплате (аванс 50% или 100% по счёту с НДС)',
      });
    }

    // Ориентировочная дата поставки для предзаказа
    let estimatedDeliveryDate = null;
    if (isPreorder) {
      estimatedDeliveryDate = new Date();
      estimatedDeliveryDate.setDate(estimatedDeliveryDate.getDate() + maxLeadTimeDays);
    }

    // Создаем заказ в транзакции (и уменьшаем остаток, если заказ со склада)
    const order = await prisma.$transaction(async (tx) => {
      if (!isPreorder) {
        for (const item of items) {
          await tx.product.update({
            where: { id: item.productId },
            data: { stockQty: { decrement: item.quantity } },
          });
        }
      }

      return tx.order.create({
      data: {
        userId: req.user.id,
        orderType: isPreorder ? 'PREORDER' : 'IN_STOCK',
        status: 'PENDING',
        totalAmount,
        paymentMethod,
        deliveryMethod,
        estimatedDeliveryDate,
        comment: comment || null,
        items: {
          create: orderItemsData,
        },
      },
      include: {
        items: { include: { product: true } },
      },
    });
    });

    res.status(201).json({ order });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message });
    }
    res.status(500).json({ error: error.message || 'Ошибка при оформлении заявки' });
  }
});

// 2. Получить свои заказы и предзаказы (Для личного кабинета дилера)
router.get('/my', requireAuth, async (req, res) => {
  try {
    const orders = await prisma.order.findMany({
      where: { userId: req.user.id },
      include: {
        items: { include: { product: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ orders });
  } catch (error) {
    res.status(500).json({ error: 'Ошибка загрузки истории заказов' });
  }
});

// 3. АДМИН: Получить все заказы всех дилеров
router.get('/all', requireAuth, requireAdmin, async (req, res) => {
  try {
    const orders = await prisma.order.findMany({
      include: {
        user: { select: { id: true, companyName: true, inn: true, phone: true, email: true } },
        items: { include: { product: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ orders });
  } catch (error) {
    res.status(500).json({ error: 'Ошибка загрузки всех заказов' });
  }
});

// 4. АДМИН: Изменить статус заказа / предзаказа
router.patch('/:id/status', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { status } = req.body;
    const order = await prisma.order.update({
      where: { id: Number(req.params.id) },
      data: { status },
    });
    res.json({ order });
  } catch (error) {
    res.status(400).json({ error: 'Ошибка обновления статуса' });
  }
});

// 5. АДМИН: Получить список всех дилеров и управлять их верификацией/скидкой
router.get('/dealers', requireAuth, requireAdmin, async (req, res) => {
  const dealers = await prisma.user.findMany({
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      email: true,
      companyName: true,
      inn: true,
      phone: true,
      role: true,
      dealerTier: true,
      isVerified: true,
      createdAt: true,
    },
  });
  res.json({ dealers });
});

router.patch('/dealers/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { isVerified, dealerTier, role } = req.body;
    const updated = await prisma.user.update({
      where: { id: Number(req.params.id) },
      data: {
        ...(isVerified !== undefined && { isVerified }),
        ...(dealerTier !== undefined && { dealerTier }),
        ...(role !== undefined && { role }),
      },
    });
    res.json({ dealer: updated });
  } catch (error) {
    res.status(400).json({ error: 'Ошибка обновления дилера' });
  }
});

module.exports = router;