const express = require('express');
const controller = require('../controllers/reportController');

const router = express.Router();

router.get('/summary', controller.getDashboardSummary);
router.get('/daily', controller.getDailyReport);

module.exports = router;
