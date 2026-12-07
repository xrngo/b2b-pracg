import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import pdfParse from 'pdf-parse';
import { prisma } from '../prisma.js';
import { requireAuth, requireAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();

// Настройка сохранения файлов (картинок и документов)
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = 'uploads/';
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  },
});

const upload = multer({ storage });

// 1. Новый роут: парсинг файла (PDF или TXT) для автозаполнения описания в форме
router.post('/parse-spec', requireAuth, requireAdmin, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Файл не загружен' });

    let extractedText = '';
    const ext = path.extname(req.file.originalname).toLowerCase();

    if (ext === '.pdf') {
      const dataBuffer = fs.readFileSync(req.file.path);
      const pdfData = await pdfParse(dataBuffer);
      extractedText = pdfData.text.trim();
    } else if (ext === '.txt' || ext === '.md') {
      extractedText = fs.readFileSync(req.file.path, 'utf-8').trim();
    } else {
      return res.status(400).json({ error: 'Поддерживаются только .pdf, .txt или .md файлы' });
    }

    // Берем первые 600 символов чистого текста для описания и название из первой строки
    const cleanText = extractedText.replace(/\s+/g, ' ').slice(0, 600);
    const firstLine = extractedText.split('\n').map(l => l.trim()).find(l => l.length > 3) || '';

    res.json({
      suggestedTitle: firstLine.slice(0, 80),
      description: cleanText,
      fileUrl: `/uploads/${req.file.filename}`,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Не удалось прочитать текст из файла' });
  }
});

// 2. Создание товара с поддержкой сразу ФОТО и PDF-спецификации
router.post(
  '/',
  requireAuth,
  requireAdmin,
  upload.fields([
    { name: 'image', maxCount: 1 },
    { name: 'datasheet', maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const { sku, title, description, basePrice, stockQty, leadTimeDays, categoryId } = req.body;

      const imageUrl = req.files?.image?.[0] ? `/uploads/${req.files.image[0].filename}` : req.body.imageUrl || null;
      const datasheetUrl = req.files?.datasheet?.[0] ? `/uploads/${req.files.datasheet[0].filename}` : req.body.datasheetUrl || null;

      const product = await prisma.product.create({
        data: {
          sku,
          title,
          description: description || '',
          basePrice: parseFloat(basePrice),
          stockQty: parseInt(stockQty, 10) || 0,
          leadTimeDays: parseInt(leadTimeDays, 10) || 14,
          categoryId: categoryId ? parseInt(categoryId, 10) : null,
          imageUrl,
          datasheetUrl,
        },
      });

      res.status(201).json({ product });
    } catch (err) {
      res.status(400).json({ error: err.message || 'Ошибка при создании товара' });
    }
  }
);

export default router;