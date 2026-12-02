const express = require('express');
const controller = require('../controllers/orderController');

const router = express.Router();

router.get('/products', controller.getStoreProducts);
router.post('/orders', controller.createOrder);
router.post('/track', controller.trackOrder);

module.exports = router;
