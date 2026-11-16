require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const path = require('path');
const prisma = require('./prisma');

const authRoutes = require('./routes/authRoutes');
const catalogRoutes = require('./routes/catalogRoutes');

const app = express();

// 1. CORS должен идти САМЫМ ПЕРВЫМ, до helmet и роутов!
app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:5173',
  credentials: true,
}));

// 2. Защита заголовков (с разрешением загрузки картинок/PDF на фронтенд)
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

// 3. Парсинг JSON и кук
app.use(express.json({ limit: '10kb' }));
app.use(cookieParser());

// 4. Раздача загруженных файлов (картинки и PDF)
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// 5. Лимит запросов
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  message: { error: 'Слишком много запросов, попробуйте позже' },
});
app.use('/api', apiLimiter);

// 6. Роуты API
app.use('/api/auth', authRoutes);
app.use('/api/catalog', catalogRoutes);

const orderRoutes = require('./routes/orderRoutes');
// ...
app.use('/api/orders', orderRoutes);

app.get('/api/health', async (req, res) => {
  try {
    const userCount = await prisma.user.count();
    res.json({ status: 'ok', usersInDb: userCount });
  } catch (error) {
    res.status(500).json({ status: 'error', message: 'Ошибка подключения к БД' });
  }
});


const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server started on http://localhost:${PORT}`);
});