const fs = require('fs-extra');
const path = require('path');
const crypto = require('crypto');

const dbPath = (file) => path.join(__dirname, `../database/${file}`);
const uploadPath = path.join(__dirname, `../public/uploads`);

fs.ensureDirSync(uploadPath);

// =========================================================================
// FUNGSI UTILS & OTOMATISASI EXPIRED TRANSAKSI (TIDAK BERUBAH)
// =========================================================================
const checkAndExpireTransactions = async () => {
    let orders = await fs.readJson(dbPath('orders.json')).catch(() => []);
    const now = new Date().getTime(); let updated = false;
    orders = orders.map(tx => {
        const status = (tx.status || tx.order_status || tx.payment_status || "Pending").toLowerCase();
        if (status.includes("pending") || status.includes("menunggu")) {
            const txTime = new Date(tx.created_at || now).getTime();
            if ((now - txTime) / 60000 > 15) { tx.order_status = "Expired"; tx.payment_status = "Expired"; tx.status = "Expired"; updated = true; }
        }
        return tx;
    });
    if (updated) await fs.writeJson(dbPath('orders.json'), orders, { spaces: 2 });
    return orders;
};

const getCategory = (name) => {
    const n = name.toLowerCase();
    if (n.includes('free fire') || n.includes('ff')) return 'Free Fire';
    if (n.includes('mobile legends') || n.includes('mlbb') || n.includes('ml ')) return 'Mobile Legends';
    if (n.includes('pubg')) return 'PUBG Mobile'; if (n.includes('genshin')) return 'Genshin Impact';
    if (n.includes('valorant')) return 'Valorant'; if (n.includes('point blank') || n.includes('pb ')) return 'Point Blank';
    if (n.includes('call of duty') || n.includes('codm')) return 'CODM'; if (n.includes('aov') || n.includes('arena of valor')) return 'AOV';
    if (n.includes('steam')) return 'Steam Wallet'; if (n.includes('google play')) return 'Google Play';
    return 'Lainnya';
};

exports.login = async (req, res) => {
    const { email, password } = req.body;
    const admins = await fs.readJson(dbPath('admin.json')).catch(() => []);
    const admin = admins.find(a => a.email === email && a.password === password);
    if (admin) res.json({ success: true, token: "admin-token-123", role: admin.role });
    else res.status(401).json({ error: "Email atau Password salah!" });
};

exports.getStats = async (req, res) => {
    try {
        const orders = await checkAndExpireTransactions();
        const users = await fs.readJson(dbPath('users.json')).catch(() => []);
        const products = await fs.readJson(dbPath('products.json')).catch(() => []);

        const successfulOrders = orders.filter(o => { const s = (o.status || "").toLowerCase(); return s.includes('berhasil') || s.includes('paid') || s.includes('success'); });
        const todayStr = new Date().toISOString().split('T')[0]; const monthStr = todayStr.substring(0, 7);
        const todayOrders = successfulOrders.filter(o => o.created_at && o.created_at.startsWith(todayStr));
        const monthOrders = successfulOrders.filter(o => o.created_at && o.created_at.startsWith(monthStr));

        const omzetHariIni = todayOrders.reduce((sum, o) => sum + (o.harga_jual || o.total_pay || 0), 0);
        const profitHariIni = todayOrders.reduce((sum, o) => sum + ((o.harga_jual || o.total_pay || 0) - (o.harga_modal || 0)), 0);
        const profitBulanIni = monthOrders.reduce((sum, o) => sum + ((o.harga_jual || o.total_pay || 0) - (o.harga_modal || 0)), 0);

        const productCounts = {}; successfulOrders.forEach(o => { const prodName = o.product || o.nama_produk || 'Unknown'; productCounts[prodName] = (productCounts[prodName] || 0) + 1; });
        const bestSeller = Object.keys(productCounts).sort((a,b) => productCounts[b] - productCounts[a])[0] || "-";

        let chartLabels = [], chartData = [], hasChartData = false;
        for (let i = 6; i >= 0; i--) {
            const d = new Date(); d.setDate(d.getDate() - i); const dateS = d.toISOString().split('T')[0];
            const dailyRevenue = successfulOrders.filter(o => o.created_at && o.created_at.startsWith(dateS)).reduce((sum, o) => sum + (o.harga_jual || o.total_pay || 0), 0);
            chartLabels.push(d.toLocaleDateString('id-ID', { weekday: 'short' })); chartData.push(dailyRevenue); if (dailyRevenue > 0) hasChartData = true;
        }

        res.json({ totalUsers: users.length, totalProducts: products.length, totalTransactions: successfulOrders.length, totalRevenue: successfulOrders.reduce( (sum, o) => sum + (o.harga_jual || o.total_pay || 0), 0 ), omzetHariIni, profitHariIni, profitBulanIni, bestSeller, chartData: hasChartData ? { labels: chartLabels, data: chartData } : null, recentTransactions: [...orders].reverse().slice(0, 15) });
    } catch (error) { res.status(500).json({ error: "Gagal memuat statistik database" }); }
};

exports.getApiConfig = async (req, res) => { try { const config = await fs.readJson(dbPath('apigames_config.json')).catch(() => ({})); res.json({ merchant: config.merchant || "", secret: config.secret ? true : false }); } catch(e) { res.status(500).json({ error: "Gagal memuat konfigurasi" }); } };
exports.saveApiConfig = async (req, res) => { try { await fs.writeJson(dbPath('apigames_config.json'), { merchant: req.body.merchant, secret: req.body.secret }, { spaces: 2 }); res.json({ success: true, message: "Kredensial disimpan." }); } catch(e) { res.status(500).json({ success: false }); } };
exports.testApiConnection = async (req, res) => { try { const { merchant, secret } = req.body; const signature = crypto.createHash('md5').update(merchant + secret).digest('hex'); const apiRes = await fetch(`https://v1.apigames.id/merchant/${merchant}?signature=${signature}`); if (apiRes.ok) return res.json({ success: true, message: "Akun API Valid!" }); else return res.status(400).json({ success: false, message: "Kredensial ditolak oleh APIGames." }); } catch(e) { res.status(500).json({ success: false, message: "Server APIGames tidak merespon." }); } };

// =========================================================================
// PRODUK (TIDAK BERUBAH)
// =========================================================================
exports.importProducts = async (req, res) => {
    const startTime = Date.now();
    if (!req.file) return res.status(400).json({ success: false, message: "File JSON tidak ditemukan." });
    let backupProducts = []; try { backupProducts = await fs.readJson(dbPath('products.json')).catch(() => []); } catch(e) {}
    try {
        const fileContent = await fs.readFile(req.file.path, 'utf8'); const json = JSON.parse(fileContent); const data = json.data ? json.data : json;
        if (!Array.isArray(data)) { await fs.unlink(req.file.path).catch(()=>{}); return res.status(400).json({ success: false, message: "Struktur tidak valid." }); }
        let currentLocalProducts = [...backupProducts]; let added = 0; let updated = 0; let failed = 0;
        data.forEach(apiProd => {
            const kode = apiProd.kode_produk || apiProd.kode || apiProd.product_code; const nama = apiProd.nama || apiProd.product_name || apiProd.name;
            if (!kode || !nama) { failed++; return; }
            const operator_id = apiProd.operator_id || apiProd.operator || ""; const rawPrice = apiProd.harga_rupiah || apiProd.harga || apiProd.price || 0; const modalFix = parseInt(rawPrice);
            const statusRaw = apiProd.status; let statusFinal = (statusRaw === 1 || statusRaw === 'Aktif' || statusRaw === 'Normal' || statusRaw === 'aktif') ? 'Aktif' : 'Gangguan';
            let existingIndex = currentLocalProducts.findIndex(p => p.kode_produk === kode);
            if (existingIndex !== -1) {
                let existingProd = currentLocalProducts[existingIndex];
                let finalModal = modalFix > 0 ? modalFix : (parseInt(existingProd.harga_modal) || 0);
                let currentMarkup = existingProd.markup !== undefined ? parseInt(existingProd.markup) : 1500;
                currentLocalProducts[existingIndex] = { ...existingProd, nama: nama, operator_id: operator_id, harga_modal: finalModal, status: statusFinal, markup: currentMarkup, harga_jual: finalModal + currentMarkup }; updated++;
            } else {
                let defaultMarkup = 1500; currentLocalProducts.push({ kode_produk: kode, nama: nama, operator_id: operator_id, harga_modal: modalFix, status: statusFinal, kategori_game: getCategory(nama), gambar_game: "", markup: defaultMarkup, harga_jual: modalFix + defaultMarkup }); added++;
            }
        });
        await fs.writeJson(dbPath('products.json'), currentLocalProducts, { spaces: 2 }); await fs.unlink(req.file.path).catch(()=>{});
        res.json({ success: true, added, updated, failed, total: currentLocalProducts.length, time: `${Date.now() - startTime}ms` });
    } catch (error) { if (req.file) await fs.unlink(req.file.path).catch(()=>{}); await fs.writeJson(dbPath('products.json'), backupProducts, { spaces: 2 }); res.status(500).json({ success: false, message: "Gagal memproses file. Database aman." }); }
};

exports.updateProductPrice = async (req, res) => {
    try {
        const { id } = req.params; const { markup, harga_jual, promo_price, promo_start, promo_end } = req.body;
        let products = await fs.readJson(dbPath('products.json')).catch(() => []);
        let index = products.findIndex(p => p.kode_produk === id);
        if (index === -1) return res.status(404).json({ success: false, message: "Produk tidak ditemukan." });

        const modal = parseInt(products[index].harga_modal || products[index].harga_rupiah || 0 ); const newHargaJual = parseInt(harga_jual); const newMarkup = parseInt(markup);
        if (newHargaJual < modal) return res.status(400).json({ success: false, message: "Harga jual tidak boleh lebih rendah dari harga modal." });

        products[index].harga_modal = modal; products[index].markup = newMarkup; products[index].harga_jual = newHargaJual;
        if(promo_price) { products[index].promo_price = parseInt(promo_price); products[index].promo_start = promo_start; products[index].promo_end = promo_end; }
        else { delete products[index].promo_price; delete products[index].promo_start; delete products[index].promo_end; }

        await fs.writeJson(dbPath('products.json'), products, { spaces: 2 });
        res.json({ success: true, message: "Harga produk & promo berhasil diperbarui." });
    } catch (e) { res.status(500).json({ success: false, message: "Gagal menyimpan perubahan." }); }
};

exports.toggleProduct = async (req, res) => {
    try {
        const products = await fs.readJson(dbPath('products.json')).catch(() => []);

        const product = products.find(p => p.kode_produk === req.params.kode);

        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Produk tidak ditemukan"
            });
        }

        product.hidden = req.body.visible ? false : true;

        await fs.writeJson(dbPath('products.json'), products, { spaces: 2 });

        res.json({
            success: true,
            message: "Produk berhasil diperbarui"
        });

    } catch (err) {
        console.error(err);
        res.status(500).json({
            success: false,
            message: "Server Error"
        });
    }
};

// =========================================================================
// PERBAIKAN: GET PRODUCTS DENGAN FILTER CATEGORY GAME DARI QUERY
// =========================================================================
exports.getProducts = async (req, res) => {
    try {
        const products = await fs.readJson(dbPath('products.json')).catch(() => []);
        const page = parseInt(req.query.page) || 1; 
        const limit = parseInt(req.query.limit) || 25; 
        const search = (req.query.search || "").toLowerCase();
        
        // MENANGKAP PARAMETER GAME DARI QUERY URL
        const gameFilter = (req.query.game || "").toLowerCase();

        let filteredProducts = products.filter(p => !p.hidden);
        
        // MENERAPKAN FILTER BERDASARKAN SEARCH DAN GAME
        if (search || gameFilter) { 
            filteredProducts = products.filter(p => {
                let matchSearch = true;
                let matchGame = true;

                if (search) {
                    matchSearch = (p.nama && p.nama.toLowerCase().includes(search)) || 
                                  (p.kode_produk && p.kode_produk.toLowerCase().includes(search)) || 
                                  (p.kategori_game && p.kategori_game.toLowerCase().includes(search));
                }

                if (gameFilter) {
                    matchGame = p.kategori_game && p.kategori_game.toLowerCase() === gameFilter;
                }

                return matchSearch && matchGame;
            }); 
        }

        const visibleProducts = filteredProducts.filter(p => !p.hidden);

        const totalItems = filteredProducts.length; 
        const totalPages = Math.ceil(totalItems / limit); 
        const offset = (page - 1) * limit;
        const now = new Date();

        const paginatedData = visibleProducts.slice(offset, offset + limit).map(p => {
            const modalFix = parseInt(p.harga_modal || p.harga_rupiah || 0);
            let markupFix = p.markup !== undefined ? parseInt(p.markup) : (p.harga_jual ? (parseInt(p.harga_jual) - modalFix) : 1500);
            if (markupFix < 0) markupFix = 1500;
            let jualFix = parseInt(p.harga_jual || (modalFix + markupFix));

            let isPromoActive = false;
            if (p.promo_price && p.promo_start && p.promo_end) {
                const start = new Date(p.promo_start); const end = new Date(p.promo_end);
                if (now >= start && now <= end) { jualFix = parseInt(p.promo_price); isPromoActive = true; }
            }
            return { ...p, harga_modal: modalFix, markup: markupFix, harga_jual: jualFix, isPromoActive };
        });

        res.json({ success: true, data: paginatedData, pagination: { total: totalItems, totalPages: totalPages === 0 ? 1 : totalPages, currentPage: page, limit: limit } });
    } catch (e) { 
        res.status(500).json({ success: false, message: "Gagal memuat database katalog" }); 
    }
};

exports.deleteAllProducts = async (req, res) => { try { await fs.writeJson(dbPath('products.json'), [], { spaces: 2 }); res.json({ success: true, message: "Katalog dihapus." }); } catch(e) { res.status(500).json({ success: false }); } };
exports.exportProducts = async (req, res) => { try { const products = await fs.readJson(dbPath('products.json')).catch(() => []); res.setHeader('Content-disposition', 'attachment; filename=ocagames_katalog.json'); res.setHeader('Content-type', 'application/json'); res.write(JSON.stringify(products, null, 2)); res.end(); } catch(e) { res.status(500).json({ error: "Gagal Export" }); } };
exports.getSettings = async (req, res) => { const settings = await fs.readJson(dbPath('settings.json')).catch(() => ({})); res.json(settings); };
exports.updateSettings = async (req, res) => { await fs.writeJson(dbPath('settings.json'), req.body, { spaces: 2 }); res.json({ success: true, message: "Pengaturan berhasil disimpan" }); };

// =========================================================================
// PERBAIKAN BUG KRITIS: CMS BANNER (UPDATE vs OVERWRITE)
// =========================================================================
exports.getBanners = async (req, res) => {
    const data = await fs.readJson(dbPath('cms_banners.json')).catch(() => []);
    res.json(data);
};

exports.saveBanners = async (req, res) => {
    // req.body di sini adalah Array dari banner, karena frontend mengirim seluruh array.
    try {
        let existingBanners = await fs.readJson(dbPath('cms_banners.json')).catch(() => []);
        const incomingBanners = req.body;

        // Memastikan tidak kehilangan properti ID dan memastikan format "Aktif" dipertahankan.
        const mergedBanners = incomingBanners.map(inc => {
            const oldData = existingBanners.find(e => e.id === inc.id) || {};
            // Utamakan data baru, tapi biarkan sisa data lama hidup jika undefined di payload
            return {
                id: inc.id || oldData.id,
                title: inc.title !== undefined ? inc.title : oldData.title,
                sub: inc.sub !== undefined ? inc.sub : oldData.sub,
                img: inc.img || oldData.img || "",
                badge: inc.badge !== undefined ? inc.badge : oldData.badge,
                link: inc.link !== undefined ? inc.link : oldData.link,
                start: inc.start !== undefined ? inc.start : oldData.start,
                end: inc.end !== undefined ? inc.end : oldData.end,
                status: inc.status !== undefined ? inc.status : (oldData.status || "Aktif")
            };
        });

        await fs.writeJson(dbPath('cms_banners.json'), mergedBanners, { spaces: 2 });
        res.json({ success: true, message: "Banner disimpan." });
    } catch (e) {
        res.status(500).json({ success: false, message: "Gagal mengupdate banner" });
    }
};

exports.getGames = async (req, res) => { const data = await fs.readJson(dbPath('cms_games.json')).catch(() => []); res.json(data); };
exports.saveGames = async (req, res) => { await fs.writeJson(dbPath('cms_games.json'), req.body, { spaces: 2 }); res.json({ success: true, message: "Pengaturan Game disimpan." }); };
exports.getPopup = async (req, res) => { const data = await fs.readJson(dbPath('cms_popup.json')).catch(() => ({})); res.json(data); };
exports.savePopup = async (req, res) => { await fs.writeJson(dbPath('cms_popup.json'), req.body, { spaces: 2 }); res.json({ success: true, message: "Popup Promosi disimpan." }); };
exports.getCarouselConfig = async (req, res) => { const data = await fs.readJson(dbPath('cms_carousel.json')).catch(() => ({ autoSlide: true, speed: 3, maxItems: 5 })); res.json(data); };
exports.saveCarouselConfig = async (req, res) => { await fs.writeJson(dbPath('cms_carousel.json'), req.body, { spaces: 2 }); res.json({ success: true, message: "Pengaturan Carousel disimpan." }); };

exports.getMedia = async (req, res) => { try { const files = await fs.readdir(uploadPath); const images = files.filter(f => f.match(/\.(jpg|jpeg|png|gif|webp|svg)$/i)).map(f => `/uploads/${f}`); res.json({ success: true, data: images }); } catch(e) { res.json({ success: true, data: [] }); } };
exports.uploadMedia = async (req, res) => { try { if (!req.file) return res.status(400).json({ success: false, message: "Pilih gambar terlebih dahulu." }); const ext = path.extname(req.file.originalname); const fileName = `${Date.now()}${ext}`; const targetPath = path.join(uploadPath, fileName); await fs.move(req.file.path, targetPath); res.json({ success: true, url: `/uploads/${fileName}`, message: "Gambar berhasil diunggah." }); } catch(e) { res.status(500).json({ success: false, message: "Gagal upload gambar." }); } };

// =========================================================================
// TRANSAKSI & USER HANDLERS (TIDAK BERUBAH)
// =========================================================================
exports.getTransactions = async (req, res) => {
    try {
        const orders = await checkAndExpireTransactions();
        const page = parseInt(req.query.page) || 1; const limit = parseInt(req.query.limit) || 25; const search = (req.query.search || "").toLowerCase(); const statusFilter = (req.query.status || "").toLowerCase();
        let filtered = orders.reverse();
        if (statusFilter && statusFilter !== 'all') { filtered = filtered.filter(o => { const s = (o.status || "").toLowerCase(); if (statusFilter === 'sukses') return s.includes('berhasil') || s.includes('paid'); if (statusFilter === 'pending') return s.includes('pending') || s.includes('menunggu'); if (statusFilter === 'gagal') return s.includes('gagal') || s.includes('failed') || s.includes('expired'); if (statusFilter === 'refund') return s.includes('refund'); return true; }); }
        if (search) { filtered = filtered.filter(o => (o.order_id && o.order_id.toLowerCase().includes(search)) || (o.invoice && o.invoice.toLowerCase().includes(search)) || (o.product && o.product.toLowerCase().includes(search)) || (o.buyer_name && o.buyer_name.toLowerCase().includes(search)) ); }
        const totalItems = filtered.length; const totalPages = Math.ceil(totalItems / limit); const offset = (page - 1) * limit;
        res.json({ success: true, data: filtered.slice(offset, offset + limit), pagination: { total: totalItems, totalPages: totalPages === 0 ? 1 : totalPages, currentPage: page, limit: limit } });
    } catch (e) { res.status(500).json({ success: false, message: "Gagal memuat transaksi" }); }
};
exports.retryTransaction = async (req, res) => { try { const { id } = req.params; let orders = await fs.readJson(dbPath('orders.json')).catch(() => []); let index = orders.findIndex(o => o.order_id === id || o.invoice === id); if (index === -1) return res.status(404).json({ success: false, message: "Transaksi tidak ditemukan." }); orders[index].status = "Diproses (Retry)"; orders[index].order_status = "Diproses (Retry)"; await fs.writeJson(dbPath('orders.json'), orders, { spaces: 2 }); res.json({ success: true, message: "Transaksi di-retry." }); } catch (e) { res.status(500).json({ success: false, message: "Gagal retry." }); } };
exports.refundTransaction = async (req, res) => { try { const { id } = req.params; let orders = await fs.readJson(dbPath('orders.json')).catch(() => []); let users = await fs.readJson(dbPath('users.json')).catch(() => []); let orderIndex = orders.findIndex(o => o.order_id === id || o.invoice === id); if (orderIndex === -1) return res.status(404).json({ success: false, message: "Transaksi tidak ditemukan." }); let order = orders[orderIndex]; if ((order.status || "").toLowerCase().includes('refund')) return res.status(400).json({ success: false, message: "Sudah di-refund." }); orders[orderIndex].status = "Refunded"; orders[orderIndex].order_status = "Refunded"; const userEmail = order.email || order.user_id; if (userEmail) { let userIndex = users.findIndex(u => u.email === userEmail || u.id === userEmail); if (userIndex !== -1) { users[userIndex].saldo = (users[userIndex].saldo || 0) + (order.harga_jual || order.total_pay || 0); await fs.writeJson(dbPath('users.json'), users, { spaces: 2 }); } } await fs.writeJson(dbPath('orders.json'), orders, { spaces: 2 }); res.json({ success: true, message: "Berhasil di-refund." }); } catch (e) { res.status(500).json({ success: false, message: "Gagal refund." }); } };
exports.getUsers = async (req, res) => { try { const users = await fs.readJson(dbPath('users.json')).catch(() => []); const orders = await fs.readJson(dbPath('orders.json')).catch(() => []); const page = parseInt(req.query.page) || 1; const limit = parseInt(req.query.limit) || 25; const search = (req.query.search || "").toLowerCase(); const usersWithStats = users.map(u => { const userOrders = orders.filter(o => o.email === u.email || o.user_id === u.id); const successOrders = userOrders.filter(o => (o.status || "").toLowerCase().includes('berhasil') || (o.status || "").toLowerCase().includes('paid')); return { ...u, total_transaksi: userOrders.length, total_pengeluaran: successOrders.reduce((sum, o) => sum + (o.harga_jual || o.total_pay || 0), 0), status: u.status || 'Aktif', daftar: u.created_at || '-' }; }); let filtered = usersWithStats; if (search) { filtered = filtered.filter(u => (u.nama && u.nama.toLowerCase().includes(search)) || (u.email && u.email.toLowerCase().includes(search)) || (u.no_hp && String(u.no_hp).includes(search)) ); } const totalItems = filtered.length; const totalPages = Math.ceil(totalItems / limit); const offset = (page - 1) * limit; res.json({ success: true, data: filtered.slice(offset, offset + limit), pagination: { total: totalItems, totalPages: totalPages === 0 ? 1 : totalPages, currentPage: page, limit: limit } }); } catch (e) { res.status(500).json({ success: false, message: "Gagal memuat data pengguna" }); } };
exports.toggleBlockUser = async (req, res) => { try { const { email } = req.params; let users = await fs.readJson(dbPath('users.json')).catch(() => []); let index = users.findIndex(u => u.email === email || u.id === email); if (index === -1) return res.status(404).json({ success: false, message: "Tidak ditemukan." }); users[index].status = (users[index].status || 'Aktif') === 'Aktif' ? 'Diblokir' : 'Aktif'; await fs.writeJson(dbPath('users.json'), users, { spaces: 2 }); res.json({ success: true, message: `Status diubah menjadi ${users[index].status}.` }); } catch (e) { res.status(500).json({ success: false, message: "Gagal mengubah status." }); } };
