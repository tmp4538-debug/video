const express = require('express');
const http = require('http');
const socketio = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = socketio(server);

const PORT = process.env.PORT || 3000;

// Odanın mevcut içerik durumunu tutacak değişken
let currentContentState = {
    type: 'youtube', 
    url: null,       
    videoId: 'dQw4w9WgXcQ', // Başlangıç videosu
    state: -1, // -1: Yüklenmedi, 1: Oynatılıyor, 2: Durduruldu, 3: Hazır
    time: 0,
};

const activeUsers = {}; 

app.use(express.static(__dirname)); 

// Online kullanıcı listesini güncelleyip tüm kullanıcılara gönderir
function updateUsersList() {
    const usernames = Object.values(activeUsers).map(user => user.username); 
    io.emit('updateUsers', usernames); 
}

// --- Socket.IO Bağlantı Yönetimi ---

io.on('connection', (socket) => {
    console.log(`Yeni bir kullanıcı bağlandı. Socket ID: ${socket.id}`);

    // 1. Kullanıcı Odaya Katıldığında (joinRoom)
    socket.on('joinRoom', (username) => {
        socket.username = username;
        activeUsers[socket.id] = { username: username }; 
        
        updateUsersList(); // Kullanıcı listesini güncelle

        // Yeni bağlanan kullanıcıya mevcut içerik durumunu gönder (İlk senkronizasyon)
        if (currentContentState.type) {
            socket.emit('loadContent', { 
                type: currentContentState.type, 
                url: currentContentState.url,
                videoId: currentContentState.videoId,
                username: 'Sistem' 
            });
            if (currentContentState.type === 'youtube' && currentContentState.state !== -1) {
                socket.emit('syncVideo', currentContentState);
            }
        }
        
        // WebRTC: Yeni bağlanan kullanıcının diğer kullanıcılara bildirilmesi (Peer bağlantısını başlatır)
        socket.broadcast.emit('user-connected', socket.id);
    });
    
    // WebRTC Sinyalizasyonu (Teklif, Cevap ve Aday İletimi)
    socket.on('offer', (id, message) => { socket.to(id).emit('offer', socket.id, message); });
    socket.on('answer', (id, message) => { socket.to(id).emit('answer', socket.id, message); });
    socket.on('candidate', (id, message) => { socket.to(id).emit('candidate', socket.id, message); });

    // 2. İçerik Yükleme Komutu Geldiğinde (URL Yapıştırma veya Arama Sonucu)
    socket.on('loadContent', (data) => {
        currentContentState.type = data.type;
        currentContentState.url = data.url || null;
        currentContentState.videoId = data.videoId || null;
        currentContentState.state = (data.type === 'youtube') ? 3 : -1; // YouTube ise hazırla, diğeriyse bekle
        currentContentState.time = 0;

        // Tüm odaya yeni içeriği yükle komutunu gönder
        io.emit('loadContent', data); 
    });

    // 3. Video Senkronizasyon Eylemi (4 Saniye Tolerans ile)
    socket.on('videoAction', (data) => {
        if (currentContentState.type !== 'youtube') return;

        // 4 saniyeden fazla fark varsa veya durum değiştiyse senkronize et
        if (data.state !== currentContentState.state || Math.abs(data.time - currentContentState.time) > 4) {
            currentContentState.state = data.state;
            currentContentState.time = data.time;
            
            if (data.state === 1 || data.state === 2) { 
                // Kendisi hariç herkese senkronize etme komutunu gönder
                socket.broadcast.emit('syncVideo', currentContentState);
            }
        }
    });

    // 4. Bağlantı Koptuğunda
    socket.on('disconnect', () => {
        if (socket.username) {
            delete activeUsers[socket.id]; 
            updateUsersList(); // Kullanıcı listesini güncelle
        }
        // WebRTC: Ayrılan kullanıcıyı diğerlerine bildir
        socket.broadcast.emit('user-disconnected', socket.id);
    });
});

server.listen(PORT, () => console.log(`Sunucu http://localhost:${PORT} adresinde çalışıyor...`));