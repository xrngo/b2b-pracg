const express = require('express');
const { z } = require('zod');
const multer = require('multer');
const path = require('path');
const prisma = require('../prisma');
const { requireAuth, requireAdmin } = require('../middleware/authMiddleware');
const upload = require('../middleware/uploadMiddleware');
const fs = require('fs');

const router = express.Router();
const specUpload = multer({ storage: multer.memoryStorage() }); // Отдельный загрузчик без фильтрации .txt/.md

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

// 2.5 Автозаполнение названия и описания из загруженного PDF, TXT или MD файла
router.post('/parse-spec', requireAuth, requireAdmin, specUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Файл не передан' });
    }

    const ext = path.extname(req.file.originalname).toLowerCase();
    let text = '';

    if (ext === '.pdf') {
      const pdfParse = require('pdf-parse');
      const pdfData = await pdfParse(req.file.buffer);
      text = pdfData.text || '';
    } else {
      text = req.file.buffer.toString('utf-8');
    }

    const cleanText = text.trim();
    if (!cleanText) {
      return res.status(400).json({ error: 'Файл пустой' });
    }

    const lines = cleanText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 1);

    res.json({
      suggestedTitle: (lines[0] || '').slice(0, 80),
      description: cleanText.replace(/\s+/g, ' ').slice(0, 600),
    });
  } catch (error) {
    console.error('Ошибка парсинга спецификации:', error);
    res.status(500).json({ error: 'Ошибка чтения текста из файла' });
  }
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
        stockQty: 0,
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
        stockQty: 0,
        leadTimeDays: 18,
        categoryId: catUps.id,
      },
    ];

    const result = await prisma.product.createMany({
      data: demoProducts,
      skipDuplicates: true,
    });

    res.json({
      message: result.count > 0
        ? `Добавлено демо-позиций: ${result.count}`
        : 'Все демо-товары уже есть в каталоге',
    });
  } catch (error) {
    console.error('Ошибка seed:', error);
    res.status(500).json({ error: error.message || 'Ошибка заполнения демо-данных' });
  }
});

// 5. Удалить позицию из каталога (Только АДМИН)
router.delete('/products/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const productId = Number(req.params.id);
    const product = await prisma.product.findUnique({ where: { id: productId } });

    if (!product) {
      return res.status(404).json({ error: 'Товар не найден' });
    }

    // Проверяем, есть ли товар в АКТИВНЫХ заказах (не завершённых и не отменённых)
    const activeOrdersCount = await prisma.orderItem.count({
      where: {
        productId,
        order: {
          status: {
            notIn: ['COMPLETED', 'CANCELLED'],
          },
        },
      },
    });

    if (activeOrdersCount > 0) {
      return res.status(400).json({
        error: 'Нельзя удалить товар: он находится в активных заявках. Сначала завершите («Отгружен») или отмените («Отменён») эти заявки.',
      });
    }

    // Удаляем связанные позиции из завершённых/отменённых заказов и сам товар в транзакции
    await prisma.$transaction([
      prisma.orderItem.deleteMany({ where: { productId } }),
      prisma.product.delete({ where: { id: productId } }),
    ]);

    // Удаляем прикреплённые фото и PDF с диска, если они были
    [product.imageUrl, product.specPdfUrl].forEach((fileUrl) => {
      if (fileUrl) {
        const filePath = path.join(__dirname, '../../', fileUrl);
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      }
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Ошибка удаления товара:', error);
    res.status(500).json({ error: 'Ошибка при удалении оборудования' });
  }
});

module.exports = router;