// Tek başına oyunun "bağlantısı": mesajlar sunucuya gitmez, bu telefondaki odaya (shared/soloroom.js) gider.
import { SoloRoom } from '../shared/soloroom.js?v=20270101204640';
import { TutorRoom } from '../shared/tutor.js?v=20270101204640';

export class SoloLink {
  // onMessage(mesaj): sunucudan gelmiş gibi oyuna iletilir.
  constructor(onMessage) {
    this.onMessage = onMessage;
    this.room = null;
    this.timer = 0;
  }

  emit(room, m) {
    const copy = JSON.parse(JSON.stringify(m));
    // Oyun bittikten sonra yolda kalan mesajlar ekrana ulaşmasın.
    queueMicrotask(() => { if (this.room === room) this.onMessage(copy); });
  }

  // Oyunun sunucuya yolladığı mesajlar buraya gelir. { t: 'solo', easy } yeni oyunu başlatır.
  send(m) {
    if (m.t === 'solo') {
      this.stop();
      const room = m.tut
        ? new TutorRoom(m.easy === true, (x) => this.emit(room, x), m.role) // öğretici bölüm
        : new SoloRoom(m.easy === true, (x) => this.emit(room, x), Math.random, m.role, m.lv);
      this.room = room;
      room.start();
      this.timer = setInterval(() => {
        try {
          room.tick(performance.now());
        } catch (err) {
          console.error('Oyun hatası:', err);
          this.emit(room, { t: 'opp_left' });
          clearInterval(this.timer);
        }
      }, 50);
      return;
    }
    if (!this.room) return;
    this.room.msg(m);
    if (m.t === 'leave') this.stop();
  }

  stop() {
    clearInterval(this.timer);
    if (this.room) this.room.closed = true;
    this.room = null;
  }
}
