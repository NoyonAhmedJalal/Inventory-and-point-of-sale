const express = require('express');
const controller = require('../controllers/adminController');

const router = express.Router();

router.get('/overview', controller.getOverview);

module.exports = router;
