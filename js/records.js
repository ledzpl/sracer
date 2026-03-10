const STORAGE_KEY = 'velocity-racing-records';

export class RecordManager {
  constructor() {
    this.records = this._load();
  }

  _load() {
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      return data ? JSON.parse(data) : {};
    } catch {
      return {};
    }
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.records));
    } catch { /* ignore */ }
  }

  getBest(trackId) {
    return this.records[trackId] || null;
  }

  trySetBest(trackId, time) {
    const current = this.records[trackId];
    if (!current || time < current) {
      this.records[trackId] = time;
      this._save();
      return true;
    }
    return false;
  }

  formatTime(t) {
    if (t == null || isNaN(t) || t < 0) return '--:--.--';
    const mins = Math.floor(t / 60);
    const secs = t % 60;
    return `${mins}:${secs.toFixed(2).padStart(5, '0')}`;
  }
}
