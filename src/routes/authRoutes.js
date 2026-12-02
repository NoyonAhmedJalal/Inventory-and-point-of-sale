const express = require('express');
const controller = require('../controllers/authController');
const { requireAuth, optionalAuth } = require('../middleware/auth');

const router = express.Router();

// Separate entry points keep customer and staff accounts apart.
router.post('/customer/register', controller.registerCustomer);
router.post('/customer/login', controller.loginCustomer);
router.post('/admin/register', controller.registerAdmin);
router.post('/admin/login', controller.loginStaff);

// Backwards-compatible aliases: public sign-up creates a customer and the
// generic login only accepts staff accounts.
router.post('/register', controller.registerCustomer);
router.post('/login', controller.loginStaff);

router.post('/forgot-password', controller.forgotPassword);
router.post('/reset-password', controller.resetPassword);
router.post('/logout', optionalAuth, controller.logout);
router.get('/me', requireAuth, controller.me);
router.patch('/profile', requireAuth, controller.updateProfile);

module.exports = router;
