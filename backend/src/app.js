const dotenv = require('dotenv');
dotenv.config();
const express = require('express');
const cors = require('cors');
const logger = require('./config/logger');
const requireAdmin = require('./middlewares/requireAdmin');
require('./config/prisma');
const healthRouter = require('./routes/health');
const authRoutes = require('./routes/authRoutes');
const customerRoutes = require('./routes/customerRoutes');
const menuRoutes = require('./routes/menuRoutes');
const orderRoutes = require('./routes/orderRoutes');
const errorHandler = require('./middlewares/errorHandler');
const paymentRoutes = require('./routes/paymentRoutes');


const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/api', healthRouter);
app.use('/api/auth', authRoutes);
app.use('/api/customers', requireAdmin, customerRoutes);
app.use('/api/menu', requireAdmin, menuRoutes);
app.use('/api/orders', requireAdmin, orderRoutes);
app.use('/api/payments', paymentRoutes);
app.use(errorHandler);

if (require.main === module) {
  const server = app.listen(PORT);

  server.on('listening', () => {
    logger.info(`Server is running on port ${PORT}`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      logger.error(`❌ Port ${PORT} zaten kullanımda. Mevcut process'i durdurup tekrar deneyin.`);
    } else {
      logger.error({ err }, '❌ Server başlatılamadı.');
    }
    process.exit(1);
  });
}

module.exports = app;
