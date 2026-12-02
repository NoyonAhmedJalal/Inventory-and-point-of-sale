const express = require('express');
const controller = require('../controllers/orderController');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/products', controller.getStoreProducts);

// Browsing and order tracking stay public, but placing an order requires a
// signed-in customer account.
router.post('/orders', requireAuth, requireRole('customer'), controller.createOrder);
router.get('/orders', requireAuth, requireRole('customer'), controller.listMyOrders);

router.post('/track', controller.trackOrder);

module.exports = router;
