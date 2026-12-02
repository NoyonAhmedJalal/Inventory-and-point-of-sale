const express = require('express');
const controller = require('../controllers/authController');
const { requireAuth, optionalAuth } = require('../middleware/auth');

const router = express.Router();

router.post('/register', controller.register);
router.post('/login', controller.login);
router.post('/forgot-password', controller.forgotPassword);
router.post('/reset-password', controller.resetPassword);
router.post('/logout', optionalAuth, controller.logout);
router.get('/me', requireAuth, controller.me);
router.patch('/profile', requireAuth, controller.updateProfile);

module.exports = router;
