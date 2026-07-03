const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs-extra');

const app = express();

// Pastikan folder krusial tersedia agar server tidak crash
fs.ensureDirSync(path.join(__dirname, 'uploads'));
fs.ensureDirSync(path.join(__dirname, 'database'));

// Middleware
app.use(cors());

// Limit diperbesar ke 50mb untuk mencegah PayloadTooLargeError saat Import JSON
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

// =========================================================================
// MIDDLEWARE: MAINTENANCE & EMERGENCY MODE (PREMIUM UI)
// =========================================================================
app.use(async (req, res, next) => {
    // Abaikan rute Admin agar Panel Admin & API Admin selalu dapat diakses
    if (req.path.startsWith('/admin') || req.path.startsWith('/admin-api')) {
        return next();
    }

    let settings = {};
    try {
        settings = await fs.readJson(path.join(__dirname, 'database/settings.json'));
    } catch(e) {}

    // 1. MODE DARURAT
    if (settings.isEmergency && req.path.startsWith('/api') && req.method === 'POST') {
        return res.status(503).json({ 
            success: false, 
            message: "MODE DARURAT AKTIF: Transaksi & pembayaran baru sedang ditangguhkan. Riwayat tetap bisa dilihat." 
        });
    }

    // 2. MAINTENANCE MODE (PREMIUM UI REDIRECT)
    if (settings.isMaintenance) {
        if (req.path.startsWith('/api') && req.method === 'POST') {
            return res.status(503).json({ success: false, message: "Sistem sedang maintenance." });
        }

        const ext = path.extname(req.path);
        const isHtmlPage = req.path === '/' || ext === '.html' || ext === '';
        
        if (isHtmlPage && !req.path.startsWith('/assets')) {
            const defaultMsg = "Kami sedang melakukan peningkatan sistem untuk menghadirkan pengalaman transaksi yang lebih cepat, stabil, dan aman.\n\nEstimasi penyelesaian dapat berubah sesuai proses maintenance yang sedang berlangsung.\n\nTerima kasih atas kesabaran dan pengertian Anda. Kami akan segera kembali melayani Anda.";
            let msg = (settings.maintenanceMsg || defaultMsg).replace(/\n/g, '<br>');
            
            const eta = settings.maintenanceEta || "Belum tersedia";
            const statusColor = settings.maintenanceStatusColor || "#EF4444"; 
            
            // Bersihkan nomor WA untuk format link
            const rawWa = settings.wa || "";
            let waNumber = rawWa.replace(/\D/g, '');
            if (waNumber.startsWith('0')) waNumber = '62' + waNumber.substring(1);

            const html = `
            <!DOCTYPE html>
            <html lang="id">
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>Maintenance - OcaGames</title>
                <style>
                    :root {
                        --bg-dark: #0F172A;
                        --card-bg: #1E293B;
                        --border-light: rgba(255, 255, 255, 0.08);
                        --accent: #EAB308;
                        --success: #10B981;
                        --danger: #EF4444;
                        --text-main: #F8FAFC;
                        --text-dim: #94A3B8;
                        --status-col: ${statusColor};
                    }
                    
                    * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; }
                    
                    /* Flex Layout untuk mengatasi issue overflow & footer terpotong */
                    body {
                        background: var(--bg-dark);
                        background-image: radial-gradient(circle at 50% -20%, rgba(30, 41, 59, 1) 0%, var(--bg-dark) 100%);
                        color: var(--text-main);
                        display: flex;
                        flex-direction: column;
                        min-height: 100dvh; 
                    }

                    main {
                        flex: 1;
                        display: flex;
                        flex-direction: column;
                        align-items: center;
                        justify-content: center;
                        padding: 24px 16px;
                    }

                    /* Premium Glassmorphism Card */
                    .glass-card {
                        background: rgba(30, 41, 59, 0.6);
                        backdrop-filter: blur(24px);
                        -webkit-backdrop-filter: blur(24px);
                        border: 1px solid var(--border-light);
                        border-radius: 24px;
                        padding: 40px 32px;
                        max-width: 480px;
                        width: 100%;
                        box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.4);
                        animation: fadeUp 0.6s cubic-bezier(0.16, 1, 0.3, 1) forwards;
                    }

                    @keyframes fadeUp {
                        from { opacity: 0; transform: translateY(20px); }
                        to { opacity: 1; transform: translateY(0); }
                    }

                    /* Floating Logo */
                    .logo-wrapper { text-align: center; margin-bottom: 24px; }
                    .logo-img { 
                        max-width: 140px; 
                        filter: drop-shadow(0 10px 15px rgba(0,0,0,0.4)); 
                        animation: float 4s ease-in-out infinite; 
                    }
                    @keyframes float {
                        0%, 100% { transform: translateY(0); }
                        50% { transform: translateY(-8px); }
                    }

                    /* Typography */
                    .header-title { font-size: 22px; font-weight: 800; text-align: center; margin-bottom: 16px; letter-spacing: -0.5px; }
                    .description { color: var(--text-dim); font-size: 14px; line-height: 1.6; text-align: center; margin-bottom: 32px; }

                    /* Status Info Grid */
                    .status-box {
                        background: rgba(15, 23, 42, 0.5);
                        border: 1px solid var(--border-light);
                        border-radius: 16px;
                        padding: 16px 20px;
                        margin-bottom: 32px;
                        display: flex;
                        flex-direction: column;
                        gap: 16px;
                    }
                    
                    .status-row { display: flex; align-items: center; justify-content: space-between; }
                    .status-label { color: var(--text-dim); font-size: 13px; font-weight: 600; display: flex; align-items: center; gap: 10px; }
                    .status-value { font-size: 14px; font-weight: 700; display: flex; align-items: center; gap: 8px; }

                    /* SVG Icons Fix (viewBox & overflow) */
                    .icon-svg { width: 20px; height: 20px; stroke: currentColor; stroke-width: 2; fill: none; stroke-linecap: round; stroke-linejoin: round; overflow: visible; }

                    /* Pulse Indicator */
                    .indicator-wrap { position: relative; width: 12px; height: 12px; display: flex; align-items: center; justify-content: center; margin-right: 4px;}
                    .indicator-dot { width: 8px; height: 8px; background: var(--status-col); border-radius: 50%; position: relative; z-index: 2; }
                    .indicator-pulse {
                        position: absolute; width: 100%; height: 100%; background: var(--status-col);
                        border-radius: 50%; animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite; z-index: 1;
                    }
                    @keyframes pulse { 0% { transform: scale(1); opacity: 0.8; } 100% { transform: scale(2.5); opacity: 0; } }

                    /* Buttons */
                    .btn-primary {
                        background: var(--accent); color: #000; border: none; width: 100%; padding: 14px; border-radius: 12px;
                        font-size: 15px; font-weight: 700; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 12px;
                        transition: all 0.2s ease; position: relative; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(234, 179, 8, 0.2);
                    }
                    .btn-primary:hover { filter: brightness(1.05); transform: translateY(-1px); box-shadow: 0 10px 15px -3px rgba(234, 179, 8, 0.3); }
                    .btn-primary:active { transform: translateY(1px); box-shadow: none; }
                    
                    /* Ripple Effect */
                    .btn-primary::after {
                        content: ""; position: absolute; top: 50%; left: 50%; width: 100%; height: 100%;
                        background: rgba(255, 255, 255, 0.2); border-radius: 50%; transform: translate(-50%, -50%) scale(0); opacity: 0; transition: transform 0.4s, opacity 0.4s; pointer-events: none;
                    }
                    .btn-primary:active::after { transform: translate(-50%, -50%) scale(2); opacity: 1; transition: 0s; }

                    .spinner { animation: spin 1s linear infinite; width: 20px; height: 20px; stroke: currentColor; fill: none; display: none; overflow: visible;}
                    @keyframes spin { 100% { transform: rotate(360deg); } }

                    /* Customer Service Section */
                    .cs-section { margin-top: 32px; padding-top: 24px; border-top: 1px solid var(--border-light); }
                    .cs-section h3 { font-size: 16px; font-weight: 700; margin-bottom: 8px; }
                    .cs-section p { font-size: 13px; color: var(--text-dim); line-height: 1.5; margin-bottom: 16px; }
                    
                    .btn-outline {
                        display: flex; align-items: center; justify-content: center; gap: 10px; width: 100%; padding: 12px;
                        border-radius: 12px; border: 1px solid var(--border-light); color: var(--text-main); text-decoration: none;
                        font-size: 14px; font-weight: 600; background: rgba(255, 255, 255, 0.03); transition: all 0.2s;
                    }
                    .btn-outline:hover { background: rgba(255, 255, 255, 0.08); border-color: rgba(255, 255, 255, 0.2); }

                    /* Footer */
                    footer {
                        text-align: center; padding: 24px; color: var(--text-dim); font-size: 13px;
                        font-weight: 500; opacity: 0.7; letter-spacing: 0.2px;
                    }

                    @media (max-width: 480px) {
                        .glass-card { padding: 32px 24px; }
                        .header-title { font-size: 20px; }
                        .status-box { padding: 14px 16px; }
                    }
                </style>
            </head>
            <body>
                <main>
                    <div class="glass-card">
                        <div class="logo-wrapper">
                            <img src="https://www.image2url.com/r2/default/images/1782769528362-3d2dc17e-e4a3-4cc7-9064-2d4a0d3da54f.png" alt="OcaGames Logo" class="logo-img">
                        </div>
                        
                        <h1 class="header-title">OcaGames Sedang Maintenance</h1>
                        <div class="description">${msg}</div>

                        <div class="status-box">
                            <div class="status-row">
                                <div class="status-label">
                                    <svg class="icon-svg" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="8" rx="2" ry="2"></rect><rect x="2" y="14" width="20" height="8" rx="2" ry="2"></rect><line x1="6" y1="6" x2="6.01" y2="6"></line><line x1="6" y1="18" x2="6.01" y2="18"></line></svg>
                                    Status Server
                                </div>
                                <div class="status-value" style="color: var(--status-col);">
                                    <div class="indicator-wrap"><div class="indicator-pulse"></div><div class="indicator-dot"></div></div>
                                    Offline Sementara
                                </div>
                            </div>
                            <div style="height: 1px; background: var(--border-light); width: 100%;"></div>
                            <div class="status-row">
                                <div class="status-label">
                                    <svg class="icon-svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
                                    Estimasi Selesai
                                </div>
                                <div class="status-value" style="color: var(--text-main);">${eta}</div>
                            </div>
                        </div>

                        <button class="btn-primary" id="btnReload" onclick="handleReload()">
                            <svg class="icon-svg" id="iconReload" viewBox="0 0 24 24"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>
                            <svg class="spinner" id="iconSpinner" viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg>
                            <span id="btnText">Muat Ulang Halaman</span>
                        </button>

                        <div class="cs-section">
                            <h3>Butuh Bantuan?</h3>
                            <p>Jika maintenance berlangsung lebih lama dari perkiraan atau Anda memiliki pertanyaan mengenai transaksi, silakan hubungi Customer Service kami.</p>
                            <a href="https://wa.me/${waNumber}" target="_blank" class="btn-outline">
                                <svg class="icon-svg" viewBox="0 0 24 24"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg>
                                Hubungi WhatsApp CS
                            </a>
                        </div>
                    </div>
                </main>
                
                <footer>
                    &copy; 2026 OcaGames<br>All Rights Reserved
                </footer>

                <script>
                    function handleReload() {
                        const btn = document.getElementById('btnReload');
                        document.getElementById('iconReload').style.display = 'none';
                        document.getElementById('iconSpinner').style.display = 'block';
                        document.getElementById('btnText').innerText = 'Memuat sistem...';
                        
                        btn.style.pointerEvents = 'none';
                        btn.style.opacity = '0.8';
                        
                        setTimeout(() => { window.location.reload(); }, 1500);
                    }
                </script>
            </body>
            </html>
            `;
            return res.send(html);
        }
    }
    
    next();
});

// Folder statis untuk frontend public
app.use(express.static(path.join(__dirname, 'public')));

// Import Routes
const adminRoutes = require('./routes/adminRoutes');
const apiRoutes = require('./routes/api');

// Register Routes
app.use('/admin-api', adminRoutes);
app.use('/api', apiRoutes);

// Fallback jika ada URL yang tidak ditemukan
app.use((req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Jalankan Server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`=========================================`);
    console.log(`🚀 Server OcaGames Aktif!`);
    console.log(`🌐 URL: http://localhost:${PORT}`);
    console.log(`=========================================`);
});
