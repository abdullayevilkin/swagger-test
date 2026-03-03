const express = require('express');
const fs = require('fs/promises');
const jwt = require('jsonwebtoken');
const swaggerUi = require('swagger-ui-express');

const app = express();
app.use(express.json());

const DB_FILE = './users.json';
const SECRET_KEY = 'senin_gizli_acarin'; // Reallıqda .env faylında saxlanmalıdır

// --- Verilənlər Bazası Əməliyyatları ---
async function readDB() {
    try {
        const data = await fs.readFile(DB_FILE, 'utf-8');
        return JSON.parse(data);
    } catch (error) {
        if (error.code === 'ENOENT') {
            await fs.writeFile(DB_FILE, JSON.stringify([], null, 2));
            return [];
        }
        throw error;
    }
}

async function writeDB(data) {
    await fs.writeFile(DB_FILE, JSON.stringify(data, null, 2));
}

// --- Token Yoxlama Middleware ---
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) return res.status(401).json({ message: 'Yetkisiz erişim: Token təqdim edilməyib' });

    jwt.verify(token, SECRET_KEY, (err, user) => {
        if (err) return res.status(403).json({ message: 'Qadağan: Yanlış və ya vaxtı keçmiş token' });
        req.user = user;
        next();
    });
};

// --- Swagger Konfiqurasiyası ---
const swaggerDocument = {
    openapi: '3.0.0',
    info: {
        title: 'User Management API',
        version: '1.0.0',
        description: 'JSON faylı əsasında işləyən, Token ilə qorunan istifadəçi idarəetmə servisi.',
    },
    components: {
        securitySchemes: {
            BearerAuth: {
                type: 'http',
                scheme: 'bearer',
                bearerFormat: 'JWT',
            }
        }
    },
    paths: {
        '/users': {
            post: {
                summary: 'Yeni istifadəçi yaradır (Public)',
                tags: ['Users'],
                security: [], // Token tələb etmir
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['username', 'password'],
                                properties: {
                                    username: { type: 'string', example: 'orxan123' },
                                    password: { type: 'string', example: 'gizlisifre' }
                                }
                            }
                        }
                    }
                },
                responses: {
                    '201': { description: 'İstifadəçi uğurla yaradıldı' },
                    '400': { description: 'İstifadəçi adı artıq mövcuddur' }
                }
            },
            get: {
                summary: 'Bütün istifadəçilərin siyahısını gətirir (Protected)',
                tags: ['Users'],
                security: [{ BearerAuth: [] }], // Token tələb edir!
                responses: {
                    '200': { description: 'İstifadəçi siyahısı' },
                    '401': { description: 'Token yoxdur' },
                    '403': { description: 'Token etibarsızdır' }
                }
            }
        },
        '/login': {
            post: {
                summary: 'Bearer token əldə etmək üçün giriş edir (Public)',
                tags: ['Auth'],
                security: [], // Token tələb etmir
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                required: ['username', 'password'],
                                properties: {
                                    username: { type: 'string', example: 'orxan123' },
                                    password: { type: 'string', example: 'gizlisifre' }
                                }
                            }
                        }
                    }
                },
                responses: {
                    '200': { description: 'Token uğurla yaradıldı' },
                    '401': { description: 'İstifadəçi adı və ya şifrə yanlışdır' }
                }
            }
        },
        '/users/{id}': {
            put: {
                summary: 'Mövcud istifadəçinin məlumatlarını yeniləyir (Protected)',
                tags: ['Users'],
                security: [{ BearerAuth: [] }], // Token tələb edir!
                parameters: [
                    { in: 'path', name: 'id', required: true, schema: { type: 'string' } }
                ],
                requestBody: {
                    required: true,
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                properties: {
                                    password: { type: 'string', example: 'yenisifre456' }
                                }
                            }
                        }
                    }
                },
                responses: {
                    '200': { description: 'İstifadəçi məlumatları yeniləndi' },
                    '401': { description: 'Token yoxdur' },
                    '403': { description: 'Token etibarsızdır' },
                    '404': { description: 'İstifadəçi tapılmadı' }
                }
            },
            delete: {
                summary: 'İstifadəçini sistemdən silir (Protected)',
                tags: ['Users'],
                security: [{ BearerAuth: [] }], // Token tələb edir!
                parameters: [
                    { in: 'path', name: 'id', required: true, schema: { type: 'string' } }
                ],
                responses: {
                    '200': { description: 'İstifadəçi uğurla silindi' },
                    '401': { description: 'Token yoxdur' },
                    '403': { description: 'Token etibarsızdır' },
                    '404': { description: 'İstifadəçi tapılmadı' }
                }
            }
        }
    }
};

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// --- API ENDPOINT-LƏRİ ---

// PUBLIC: Yeni istifadəçi yaratmaq
app.post('/users', async (req, res) => {
    const { username, password } = req.body;
    const users = await readDB();

    if (users.find(u => u.username === username)) {
        return res.status(400).json({ message: 'Bu istifadəçi adı artıq mövcuddur' });
    }

    const newUser = { id: Date.now().toString(), username, password };
    users.push(newUser);
    await writeDB(users);

    res.status(201).json({ message: 'İstifadəçi yaradıldı', userId: newUser.id });
});

// PUBLIC: Token almaq
app.post('/login', async (req, res) => {
    const { username, password } = req.body;
    const users = await readDB();
    const user = users.find(u => u.username === username && u.password === password);

    if (!user) {
        return res.status(401).json({ message: 'İstifadəçi adı və ya şifrə yanlışdır' });
    }

    const token = jwt.sign({ id: user.id, username: user.username }, SECRET_KEY, { expiresIn: '1h' });
    res.json({ token });
});

// PROTECTED: Bütün istifadəçiləri gətirir (Şifrələr gizlədilir)
app.get('/users', authenticateToken, async (req, res) => {
    const users = await readDB();
    // Təhlükəsizlik: Parolları çıxararaq yalnız lazım olan məlumatları qaytarırıq
    const safeUsers = users.map(user => ({ id: user.id, username: user.username }));
    res.json(safeUsers);
});

// PROTECTED: İstifadəçini yeniləyir
app.put('/users/:id', authenticateToken, async (req, res) => {
    const users = await readDB();
    const userIndex = users.findIndex(u => u.id === req.params.id);

    if (userIndex === -1) return res.status(404).json({ message: 'İstifadəçi tapılmadı' });

    users[userIndex].password = req.body.password || users[userIndex].password;
    await writeDB(users);

    res.json({ message: 'İstifadəçi yeniləndi' });
});

// PROTECTED: İstifadəçini silir
app.delete('/users/:id', authenticateToken, async (req, res) => {
    const users = await readDB();
    const filteredUsers = users.filter(u => u.id !== req.params.id);

    if (users.length === filteredUsers.length) {
        return res.status(404).json({ message: 'İstifadəçi tapılmadı' });
    }

    await writeDB(filteredUsers);
    res.json({ message: 'İstifadəçi silindi' });
});


// --- API ENDPOINT-LƏRİ ---

// Mock məqsədli avtomatik user yaradılması (Sistemin sıfırdan başlaya bilməsi üçün)
app.post('/login', async (req, res) => {
    const { username, password } = req.body;
    const db = await readDB();
    let user = db.users.find(u => u.username === username && u.password === password);

    // Test üçün user yoxdursa avtomatik yaradırıq
    if (!user) {
        user = { id: `u_${Date.now()}`, username, password };
        db.users.push(user);
        await writeDB(db);
    }
    const token = jwt.sign({ id: user.id, username: user.username }, SECRET_KEY, { expiresIn: '2h' });
    res.json({ token });
});

// 1. Müştəri Yaratmaq
app.post('/customers', authenticateToken, async (req, res) => {
    const { fullName, fin } = req.body;
    const db = await readDB();

    if (db.customers.find(c => c.fin === fin)) return res.status(400).json({ message: 'Bu FIN kodla müştəri artıq mövcuddur' });

    const customer = { id: `c_${Date.now()}`, userId: req.user.id, fullName, fin };
    db.customers.push(customer);
    await writeDB(db);

    res.status(201).json({ message: 'Müştəri yaradıldı', customer });
});

// 2. Müştərilərin Siyahısı
app.get('/customers', authenticateToken, async (req, res) => {
    const db = await readDB();
    res.json(db.customers);
});

// 3. Müştəriyə Hesab Açmaq
app.post('/customers/:customerId/accounts', authenticateToken, async (req, res) => {
    const { currency } = req.body;
    const customerId = req.params.customerId;
    const db = await readDB();

    if (!db.customers.find(c => c.id === customerId)) return res.status(404).json({ message: 'Müştəri tapılmadı' });

    const account = {
        id: `acc_${Date.now()}`,
        customerId,
        iban: generateIban(),
        currency: currency.toUpperCase(),
        balance: 0
    };
    db.accounts.push(account);
    await writeDB(db);

    res.status(201).json({ message: 'Hesab açıldı', account });
});

// 4. Hesaba Kart Bağlamaq (PIN Hash-lənir, PAN maskalanır)
app.post('/accounts/:accountId/cards', authenticateToken, async (req, res) => {
    const { pin } = req.body;
    const accountId = req.params.accountId;
    const db = await readDB();

    const account = db.accounts.find(a => a.id === accountId);
    if (!account) return res.status(404).json({ message: 'Hesab tapılmadı' });
    if (!pin || pin.length !== 4) return res.status(400).json({ message: 'PIN 4 rəqəmli olmalıdır' });

    const pan = generateCardNumber();
    const card = {
        id: `card_${Date.now()}`,
        accountId,
        maskedPan: maskCardNumber(pan),
        pinHash: hashData(pin), // MƏTNDƏ SAXLANMIR!
        currency: account.currency,
        status: 'ACTIVE'
    };

    db.cards.push(card);
    await writeDB(db);

    res.status(201).json({ message: 'Kart yaradıldı', card: { id: card.id, maskedPan: card.maskedPan, currency: card.currency } });
});

// 5. Müştərinin Ümumi Portfeli (Data Aggregation)
app.get('/customers/:customerId/portfolio', authenticateToken, async (req, res) => {
    const customerId = req.params.customerId;
    const db = await readDB();

    const customer = db.customers.find(c => c.id === customerId);
    if (!customer) return res.status(404).json({ message: 'Müştəri tapılmadı' });

    const customerAccounts = db.accounts.filter(a => a.customerId === customerId);
    const portfolio = {
        ...customer,
        accounts: customerAccounts.map(acc => ({
            ...acc,
            cards: db.cards.filter(c => c.accountId === acc.id).map(c => ({ id: c.id, maskedPan: c.maskedPan, status: c.status }))
        }))
    };

    res.json(portfolio);
});

const PORT = 3000;
app.listen(PORT, () => console.log(`Server işləyir: http://localhost:${PORT}\nSwagger UI: http://localhost:${PORT}/api-docs`));