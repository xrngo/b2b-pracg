const express = require('express');
const { z } = require('zod');
const prisma = require('../prisma');
const { requireAuth, requireAdmin } = require('../middleware/authMiddleware');
const upload = require('../middleware/uploadMiddleware');

const router = express.Router();

const TIER_DISCOUNTS = {
  BRONZE: 0.05,
  SILVER: 0.10,
  GOLD: 0.15,
};

// 1. Получить все категории и оборудование (с расчетом персональной цены дилера)
router.get('/products', requireAuth, async (req, res) => {
  try {
    const { categoryId, search, onlyPreorder } = req.query;

    const where = {};
    if (categoryId) where.categoryId = Number(categoryId);
    if (onlyPreorder === 'true') where.stockQty = 0;
    if (search) {
      where.OR = [
        { title: { contains: String(search), mode: 'insensitive' } },
        { sku: { contains: String(search), mode: 'insensitive' } },
      ];
    }

    const products = await prisma.product.findMany({
      where,
      include: { category: true },
      orderBy: { id: 'asc' },
    });

    const discount = req.user.isVerified ? (TIER_DISCOUNTS[req.user.dealerTier] || 0.05) : 0;

    const enrichedProducts = products.map((p) => ({
      ...p,
      dealerPrice: req.user.isVerified ? Math.round(p.basePrice * (1 - discount)) : null,
      discountPercent: req.user.isVerified ? Math.round(discount * 100) : 0,
    }));

    res.json({ products: enrichedProducts });
  } catch (error) {
    res.status(500).json({ error: 'Ошибка загрузки каталога' });
  }
});

// 2. Получить список категорий
router.get('/categories', requireAuth, async (req, res) => {
  const categories = await prisma.category.findMany({ orderBy: { id: 'asc' } });
  res.json({ categories });
});

// 3. Добавить новое оборудование (Только АДМИН + загрузка фото и PDF через Multer)
router.post(
  '/products',
  requireAuth,
  requireAdmin,
  upload.fields([
    { name: 'image', maxCount: 1 },
    { name: 'specPdf', maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const schema = z.object({
        sku: z.string().min(2),
        title: z.string().min(3),
        description: z.string().min(5),
        basePrice: z.coerce.number().positive(),
        minOrderQty: z.coerce.number().int().min(1),
        stockQty: z.coerce.number().int().min(0),
        leadTimeDays: z.coerce.number().int().min(1),
        categoryId: z.coerce.number().int(),
      });

      const data = schema.parse(req.body);
      const imageFile = req.files?.image?.[0];
      const pdfFile = req.files?.specPdf?.[0];

      const product = await prisma.product.create({
        data: {
          ...data,
          imageUrl: imageFile ? `/uploads/${imageFile.filename}` : null,
          specPdfUrl: pdfFile ? `/uploads/${pdfFile.filename}` : null,
        },
      });

      res.status(201).json({ product });
    } catch (error) {
      res.status(400).json({ error: error.message || 'Ошибка при создании товара' });
    }
  }
);

// 4. Быстрое заполнение демо-оборудованием (Только АДМИН, чтобы за 1 клик наполнить базу)
// 4. Безопасное заполнение демо-оборудованием (Только АДМИН)
router.post('/seed', requireAuth, requireAdmin, async (req, res) => {
  try {
    const catNet = await prisma.category.upsert({
      where: { slug: 'network' },
      update: {},
      create: { name: 'Сетевое оборудование', slug: 'network' },
    });
    const catSrv = await prisma.category.upsert({
      where: { slug: 'servers' },
      update: {},
      create: { name: 'Серверы и СХД', slug: 'servers' },
    });
    const catUps = await prisma.category.upsert({
      where: { slug: 'ups' },
      update: {},
      create: { name: 'Промышленные ИБП', slug: 'ups' },
    });

    const demoProducts = [
      {
        sku: 'SW-L3-48P',
        title: 'Управляемый коммутатор L3 48x1G PoE+ (4x10G SFP+)',
        description: 'Промышленный стоечный коммутатор для корпоративных ЦОД и узлов связи.',
        basePrice: 145000,
        minOrderQty: 2,
        stockQty: 14,
        leadTimeDays: 14,
        categoryId: catNet.id,
      },
      {
        sku: 'RTR-BGP-10G',
        title: 'Магистральный маршрутизатор 10G BGP Enterprise',
        description: 'Высокопроизводительный маршрутизатор с двумя блоками питания Hot-Swap.',
        basePrice: 320000,
        minOrderQty: 1,
        stockQty: 0, // Нет на складе — пойдет ТОЛЬКО в Предзаказ!
        leadTimeDays: 21,
        categoryId: catNet.id,
      },
      {
        sku: 'SRV-2U-DUAL',
        title: 'Серверная платформа 2U Dual Xeon Gold / 12xNVMe',
        description: 'Базовая платформа для виртуализации и высоконагруженных БД.',
        basePrice: 680000,
        minOrderQty: 1,
        stockQty: 2,
        leadTimeDays: 30,
        categoryId: catSrv.id,
      },
      {
        sku: 'UPS-10KVA-RM',
        title: 'ИБП Online 10 кВА (3U Rackmount) с внешним батарейным блоком',
        description: 'Двойное преобразование, чистая синусоида для защиты серверных стоек.',
        basePrice: 210000,
        minOrderQty: 2,
        stockQty: 0, // Под предзаказ с завода
        leadTimeDays: 18,
        categoryId: catUps.id,
      },
    ];

    for (const item of demoProducts) {
      await prisma.product.upsert({
        where: { sku: item.sku },
        update: {},
        create: item,
      });
    }

    res.json({ message: 'Демо-каталог успешно загружен!' });
  } catch (error) {
    console.error('Ошибка seed:', error);
    res.status(500).json({ error: error.message || 'Ошибка заполнения демо-данных' });
  }
});

module.exports = router;