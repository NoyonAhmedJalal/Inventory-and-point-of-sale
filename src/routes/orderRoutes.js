const express = require('express');
const controller = require('../controllers/orderController');

const router = express.Router();

router.get('/', controller.listOrders);
router.get('/:id', controller.getOrder);
router.patch('/:id/status', controller.updateOrderStatus);
router.patch('/:id/payment', controller.updateOrderPayment);

module.exports = router;
