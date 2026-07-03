console.log("routes/api.js berhasil dimuat");
const express = require('express');
const router = express.Router();
const fs = require('fs-extra');
const path = require('path');

const dbPath = (file) => path.join(__dirname, `../database/${file}`);

// =========================================================================
// 1. ENDPOINT: AMBIL PENGATURAN WEB (PUBLIC)
// =========================================================================
router.get('/settings', async (req, res) => {
    try {
        const settings = await fs.readJson(dbPath('settings.json')).catch(() => ({}));
        res.json(settings);
    } catch (e) {
        res.status(500).json({ success: false, message: "Gagal memuat pengaturan web" });
    }
});

// =========================================================================
// 2. ENDPOINT: AMBIL BANNER AKTIF (SINKRON JADWAL OTOMATIS)
// =========================================================================
router.get('/banners', async (req, res) => {
    try {
        const banners = await fs.readJson(dbPath('cms_banners.json')).catch(() => []);
        const now = new Date();

	console.log("FILE :", dbPath("cms_banners.json"));
	console.log("DATA :", banners);

        const activeBanners = banners.filter(b => {
            console.log("================================");
            console.log("NOW      :", now.toISOString());

            if (b.start) {
                const startDate = new Date(b.start);
                console.log("START RAW:", b.start);
                console.log("START ISO:", startDate.toISOString());

                if (!isNaN(startDate) && startDate > now) {
                    console.log("DITOLAK: Belum masuk waktu tayang");
                    return false;
                }
            }

            if (b.end) {
                const endDate = new Date(b.end);
                console.log("END RAW  :", b.end);
                console.log("END ISO  :", endDate.toISOString());

                if (!isNaN(endDate) && endDate < now) {
                    console.log("DITOLAK: Banner sudah berakhir");
                    return false;
                }
            }

            console.log("DITERIMA");
            return true;
        });

        res.json(activeBanners);

    } catch (e) {
        console.error(e);
        res.json([]);
    }
});

// =========================================================================
// 3. ENDPOINT: AMBIL DAFTAR GAME & HARGA TERMURAH (DENGAN MARKUP & PROMO)
// =========================================================================
router.get('/games', async (req, res) => {
    try {
        const games = await fs.readJson(dbPath('cms_games.json')).catch(() => []);
        const products = await fs.readJson(dbPath('products.json')).catch(() => []);
        const now = new Date();

        // Sembunyikan game yang statusnya ditutup oleh admin
        let visibleGames = games.filter(g => g.status !== '⚫ Ditutup');

        const processedGames = visibleGames.map(g => {
            // Filter produk berdasarkan kategori game ini
            const gameProducts = products.filter(p => p.kategori_game === g.name);
            
            let minPrice = 0;
            let hasActivePromo = false;

            if (gameProducts.length > 0) {
                const validPrices = gameProducts.map(p => {
                    // Kalkulasi harga promo otomatis jika sedang aktif
                    if (p.promo_price && p.promo_start && p.promo_end) {
                        const start = new Date(p.promo_start);
                        const end = new Date(p.promo_end);
                        if (!isNaN(start) && !isNaN(end) && now >= start && now <= end) {
                            hasActivePromo = true;
                            return parseInt(p.promo_price);
                        }
                    }
                    const modal = parseInt(p.harga_modal || 0);
                    const markup = parseInt(p.markup !== undefined ? p.markup : 1500);
                    return parseInt(p.harga_jual || (modal + markup));
                });
                minPrice = Math.min(...validPrices);
            }

            return {
                id: g.id,
                name: g.name,
                category: g.category || 'MOBA',
                icon: g.icon || '',
                banner: g.banner || '',
                desc: g.desc || '',
                sort: parseInt(g.sort) || 99,
                badge: g.badge || '',
                status: g.status || '🟢 Normal',
                featured: g.featured === 'true' || g.featured === true,
                min_price: minPrice > 0 ? minPrice : null,
                has_promo: hasActivePromo
            };
        });

        // Urutkan berdasarkan field urutan (sort) dari admin
        processedGames.sort((a, b) => a.sort - b.sort);

        res.json(processedGames);
    } catch (e) {
        res.status(500).json({ success: false, message: "Gagal memuat katalog game" });
    }
});

// =========================================================================
// 4. ENDPOINT: AMBIL POPUP PROMO AKTIF (SINKRON JADWAL)
// =========================================================================
router.get('/popup', async (req, res) => {
    try {
        const popup = await fs.readJson(dbPath('cms_popup.json')).catch(() => ({}));
        const now = new Date();
        
        if (popup.status === 'Aktif') {
            if (popup.start && popup.start.trim() !== '') {
                const startDate = new Date(popup.start);
                if (!isNaN(startDate) && startDate > now) return res.json({ show: false });
            }
            if (popup.end && popup.end.trim() !== '') {
                const endDate = new Date(popup.end);
                if (!isNaN(endDate) && endDate < now) return res.json({ show: false });
            }
            return res.json({ show: true, data: popup });
        }
        res.json({ show: false });
    } catch (e) {
        res.json({ show: false });
    }
});

// =========================================================================
// 5. ENDPOINT: PROSES SINKRONISASI CHECKOUT / TRANSAKSI (TIDAK DIUBAH)
// =========================================================================
router.post('/transaction', async (req, res) => {
    try {
        const { product_id, target_id, server_id, payment_method, whatsapp, buyer_name } = req.body;
        if (!product_id || !target_id || !whatsapp) {
            return res.status(400).json({ success: false, message: "Data tidak lengkap!" });
        }
        const products = await fs.readJson(dbPath('products.json')).catch(() => []);
        const product = products.find(p => p.kode_produk === product_id);

        if (!product || product.status !== 'Aktif') {
            return res.status(400).json({ success: false, message: "Produk tidak tersedia saat ini." });
        }

        const order_id = "TRX-" + Date.now();
        const newOrder = {
            order_id,
            invoice: order_id,
            product_id: product.kode_produk,
            product: product.nama,
            game_id: target_id,
            server: server_id || "",
            buyer_name: buyer_name || "Guest",
            whatsapp,
            payment_method: payment_method || "QRIS",
            harga_modal: product.harga_modal,
            harga_jual: product.harga_jual,
            status: "Pending",
            created_at: new Date().toISOString()
        };

        let orders = await fs.readJson(dbPath('orders.json')).catch(() => []);
        orders.push(newOrder);
        await fs.writeJson(dbPath('orders.json'), orders, { spaces: 2 });

        res.json({ success: true, message: "Transaksi berhasil dibuat", order_id });
    } catch (e) {
        res.status(500).json({ success: false, message: "Error memproses transaksi." });
    }
});

router.get('/test', (req, res) => {
    res.send("API OK");
});

module.exports = router;
