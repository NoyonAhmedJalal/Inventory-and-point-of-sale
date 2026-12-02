const express = require('express');
const controller = require('../controllers/saleController');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/', controller.getSales);
router.post('/', controller.createSale);
router.get('/:id', controller.getSale);
router.patch('/:id/void', requireRole('admin', 'manager'), controller.voidSale);

module.exports = router;
