const express = require('express');
const router = express.Router();
const multer = require('multer');
const adminController = require('../controllers/adminController');

const upload = multer({ dest: 'uploads/' });

router.post('/login', adminController.login);
router.get('/stats', adminController.getStats);
router.get('/settings', adminController.getSettings);
router.post('/settings', adminController.updateSettings);

router.get('/apigames/config', adminController.getApiConfig);
router.post('/apigames/save', adminController.saveApiConfig);
router.post('/apigames/test', adminController.testApiConnection);

// Manajemen Produk (LOGIKA HARGA TETAP AMAN & TIDAK DIUBAH)
router.get('/products', adminController.getProducts);
router.post('/products/import', upload.single('file'), adminController.importProducts);
router.get('/products/export', adminController.exportProducts);
router.delete('/products/clear', adminController.deleteAllProducts);
router.put('/products/:id/price', adminController.updateProductPrice);
router.put('/products/:kode/toggle', adminController.toggleProduct);

// Manajemen Transaksi & User
router.get('/transactions', adminController.getTransactions);
router.post('/transactions/:id/retry', adminController.retryTransaction);
router.post('/transactions/:id/refund', adminController.refundTransaction);
router.get('/users', adminController.getUsers);
router.post('/users/:email/toggle-block', adminController.toggleBlockUser);

// ================= FITUR BARU: CMS & MEDIA =================
router.get('/cms/banners', adminController.getBanners);
router.post('/cms/banners', adminController.saveBanners);

router.get('/cms/games', adminController.getGames);
router.post('/cms/games', adminController.saveGames);

router.get('/cms/popup', adminController.getPopup);
router.post('/cms/popup', adminController.savePopup);

router.get('/cms/carousel', adminController.getCarouselConfig);
router.post('/cms/carousel', adminController.saveCarouselConfig);

router.get('/media', adminController.getMedia);
router.post('/media/upload', upload.single('file'), adminController.uploadMedia);

module.exports = router;
