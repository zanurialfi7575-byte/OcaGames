const midtransClient = require('midtrans-client');
const fs = require('fs-extra');
const path = require('path');

const dbPath = path.join(__dirname, '../database/orders.json');

const coreApi = new midtransClient.CoreApi({
    isProduction: false,
    serverKey: process.env.MIDTRANS_SERVER_KEY,
    clientKey: process.env.MIDTRANS_CLIENT_KEY
});

function generateOrderId() {
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return `OCA-${date}-${Math.floor(1000 + Math.random() * 9000)}`;
}

// 1. CEK NICKNAME (MOCK APIGAMES)
exports.checkNickname = async (req, res) => {
    try {
        const { userId, zoneId } = req.body;
        if (!userId) return res.status(400).json({ error: "User ID diperlukan" });

        // TODO: Ganti dengan fetch asli ke APIGames
        // Simulasi respon API Games
        setTimeout(() => {
            if (userId === "000") {
                return res.status(404).json({ error: "✗ ID tidak ditemukan" });
            }
            res.json({ nickname: `Player_${userId}Gaming`, status: "success" });
        }, 1000);

    } catch (error) {
        res.status(500).json({ error: "Gagal mengecek ID" });
    }
};

// 2. CREATE ORDER
exports.createOrder = async (req, res) => {
    try {
        const { userId, zoneId, email, nickname, product, nominal, price, paymentConfig } = req.body;

        if (!userId || !email || !nominal || !paymentConfig) {
            return res.status(400).json({ error: "Data tidak lengkap" });
        }

        const orderId = generateOrderId();
        const adminFee = 500;
        const totalPay = price + adminFee;

        const newOrder = {
            order_id: orderId,
            provider_order_id: "", // Untuk ID dari APIGames nantinya
            user_id: userId,
            zone_id: zoneId || "",
            nickname: nickname,
            email: email,
            product: product,
            nominal: nominal,
            price: price,
            admin_fee: adminFee,
            total_pay: totalPay,
            payment_method: paymentConfig.name,
            payment_status: "pending", // pending, paid, failed
            order_status: "Menunggu Pembayaran", // Menunggu Pembayaran, Diproses, Berhasil, Gagal
            created_at: new Date().toISOString()
        };

        const orders = await fs.readJson(dbPath).catch(() => []);
        orders.push(newOrder);
        await fs.writeJson(dbPath, orders, { spaces: 2 });

        let parameter = {
            payment_type: paymentConfig.type,
            transaction_details: { order_id: orderId, gross_amount: totalPay },
            customer_details: { first_name: nickname, email: email }
        };

        if (paymentConfig.type === 'bank_transfer') parameter.bank_transfer = { bank: paymentConfig.subType };
        else if (paymentConfig.type === 'echannel') parameter.echannel = { bill_info1: 'Topup', bill_info2: 'OcaGames' };
        else if (paymentConfig.type === 'cstore') parameter.cstore = { store: paymentConfig.subType };
        else if (['dana', 'ovo'].includes(paymentConfig.type)) parameter.payment_type = 'qris'; 

        const transactionResponse = await coreApi.charge(parameter);
        return res.json({ order_id: orderId, midtrans_data: transactionResponse });

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Gagal membuat transaksi" });
    }
};

// 3. WEBHOOK & AUTO TOPUP LOGIC
exports.midtransWebhook = async (req, res) => {
    try {
        const statusResponse = await coreApi.transaction.notification(req.body);
        const { order_id, transaction_status, fraud_status } = statusResponse;

        let paymentStatus = "pending";
        if (transaction_status == 'capture' || transaction_status == 'settlement') paymentStatus = "paid";
        else if (['cancel', 'deny', 'expire'].includes(transaction_status)) paymentStatus = "failed";

        const orders = await fs.readJson(dbPath);
        const orderIndex = orders.findIndex(o => o.order_id === order_id);
        
        if (orderIndex !== -1 && orders[orderIndex].payment_status !== paymentStatus) {
            orders[orderIndex].payment_status = paymentStatus;
            
            // LOGIKA OTOMATISASI APIGAMES
            if (paymentStatus === "paid") {
                orders[orderIndex].order_status = "Diproses";
                console.log(`[SYSTEM] Order ${order_id} LUNAS. Mengirim ke APIGames...`);
                // TODO: Request API POST ke APIGames untuk eksekusi topup
                // fetch('https://v1.apigames.id/transaksi/http-get-v1', {...})
                
                // Simulasi sukses APIGames setelah 5 detik
                setTimeout(async () => {
                    const tempOrders = await fs.readJson(dbPath);
                    const idx = tempOrders.findIndex(o => o.order_id === order_id);
                    if(idx !== -1) {
                        tempOrders[idx].order_status = "Berhasil";
                        tempOrders[idx].provider_order_id = "API-GAMES-999912";
                        await fs.writeJson(dbPath, tempOrders, { spaces: 2 });
                    }
                }, 5000);
            } else if (paymentStatus === "failed") {
                orders[orderIndex].order_status = "Gagal";
            }

            await fs.writeJson(dbPath, orders, { spaces: 2 });
        }
        res.status(200).send('OK');
    } catch (error) {
        res.status(500).send('Error');
    }
};

exports.getOrder = async (req, res) => {
    try {
        const orders = await fs.readJson(dbPath);
        const order = orders.find(o => o.order_id === req.params.orderId);
        if (!order) return res.status(404).json({ error: "Order tidak ditemukan" });
        res.json(order);
    } catch (error) {
        res.status(500).json({ error: "Gagal memuat order" });
    }
};
