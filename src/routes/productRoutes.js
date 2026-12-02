const express = require('express');
const controller = require('../controllers/productController');
const { requireRole } = require('../middleware/auth');

const router = express.Router();
const canManage = requireRole('admin', 'manager');

router.get('/', controller.getProducts);
router.post('/', canManage, controller.createProduct);
router.get('/:id/movements', controller.getStockMovements);
router.get('/:id', controller.getProduct);
router.put('/:id', canManage, controller.updateProduct);
router.delete('/:id', canManage, controller.archiveProduct);
router.patch('/:id/restore', canManage, controller.restoreProduct);
router.patch('/:id/stock', canManage, controller.adjustStock);

module.exports = router;
