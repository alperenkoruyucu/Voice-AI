const express = require('express');
const orderController = require('../controllers/orderController');
const validate = require('../middlewares/validate');
const { orderStatusSchema } = require('../validators/orderValidator');

const router = express.Router();

router.post('/', orderController.createOrder);
router.get('/', orderController.getOrders);
router.get('/stats', orderController.getDashboardStats);
router.get('/:id', orderController.getOrderById);
router.patch('/:id/status', validate(orderStatusSchema), orderController.updateOrderStatus);

module.exports = router;