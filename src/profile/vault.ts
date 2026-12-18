import type { ProfileRepository, EncryptedVault } from './repository';
import type { VaultDocument } from '../common/types';
import { fromBytes, importDataKey, open, randomBytes, seal, toBytes } from './crypto';
import { PasswordKeyProvider, type KeyProvider } from './key-provider';

const DATA_CONTEXT = 'decision-formfill:vault-data:v1';
const EMPTY_DOCUMENT: VaultDocument = {
  schemaVersion: 1, profiles: [], activeProfileId: null, providers: [], activeProviderId: null,
};

/** The unlocked document and key are kept only in this background-page instance. */
export class ProfileVault {
  private doc: VaultDocument | null = null;
  private dek: CryptoKey | null = null;
  private envelope: EncryptedVault | null = null;
  private lastAccess = 0;
  private writing = false;
  private generation = 0;
  private readonly idleLimit = 15 * 60_000;

  constructor(private readonly repository: ProfileRepository,
    private readonly keyProviders: KeyProvider[] = [new PasswordKeyProvider()]) {}

  async exists(): Promise<boolean> { return (await this.repository.read()) !== null; }

  isUnlocked(): boolean {
    if (this.doc && Date.now() - this.lastAccess > this.idleLimit) this.lock();
    return this.doc !== null && this.dek !== null;
  }

  private touch(): void { this.lastAccess = Date.now(); }

  lock(): void {
    // JavaScript cannot promise to wipe GC-managed memory; drop references.
    this.generation++;
    this.doc = null;
    this.dek = null;
    this.envelope = null;
    this.lastAccess = 0;
  }

  // Serialize reads that install a session with writes. Lock is always immediate.
  private ensureCurrent(generation: number): void {
    if (generation !== this.generation) throw new Error('資料庫已鎖定或切換');
  }

  private install(generation: number, doc: VaultDocument, dek: CryptoKey, envelope: EncryptedVault): void {
    // A lock during storage I/O leaves committed data on disk but no session.
    if (generation !== this.generation) return;
    this.doc = doc;
    this.dek = dek;
    this.envelope = envelope;
    this.touch();
  }

  private async writeExclusively(action: () => Promise<void>): Promise<void> {
    if (this.writing) throw new Error('正在儲存其他變更，請稍後再試');
    this.writing = true;
    try {
      await action();
    } finally {
      this.writing = false;
    }
  }

  async create(password: string, kdfIterations?: number): Promise<void> {
    return this.writeExclusively(() => this.createVault(password, kdfIterations));
  }

  private async createVault(password: string, kdfIterations?: number): Promise<void> {
    const generation = this.generation;
    if (await this.exists()) throw new Error('已建立資料庫，不能覆蓋');
    if (password.length < 10) throw new Error('請使用至少 10 個字元的密碼');
    const provider = this.keyProviders[0];
    const raw = randomBytes(32);
    const key = await provider.protect(raw, password, {iterations:kdfIterations});
    const dek = await importDataKey(raw);
    raw.fill(0);
    const doc = structuredClone(EMPTY_DOCUMENT);
    const data = await seal(dek, toBytes(doc), DATA_CONTEXT);
    const envelope: EncryptedVault = { version: 1, key, data };
    this.ensureCurrent(generation);
    await this.repository.write(envelope);
    this.install(generation, doc, dek, envelope);
  }

  async exportEncrypted(): Promise<EncryptedVault> {
    if (this.writing) throw new Error('正在儲存其他變更，請稍後再試');
    const envelope = await this.repository.read();
    if (!envelope) throw new Error('尚未建立加密資料庫');
    return structuredClone(envelope);
  }

  async importEncrypted(envelope: EncryptedVault, password: string): Promise<void> {
    return this.writeExclusively(() => this.replaceWithBackup(envelope, password));
  }

  private async replaceWithBackup(envelope: EncryptedVault, password: string): Promise<void> {
    if (!envelope || envelope.version !== 1 || !envelope.key || !envelope.data) {
      throw new Error('備份檔案格式不正確');
    }
    const generation = this.generation;
    const verified = await this.verify(envelope, password, '備份密碼錯誤或備份資料已損壞');
    this.ensureCurrent(generation);
    await this.repository.write(envelope);
    this.install(generation, verified.doc, verified.dek, envelope);
  }

  async unlock(password: string): Promise<void> {
    return this.writeExclusively(async () => {
      this.lock();
      const generation = this.generation;
      const envelope = await this.repository.read();
      if (!envelope) throw new Error('尚未建立加密資料庫');
      const verified = await this.verify(envelope, password, '密碼不正確或加密資料已損壞');
      this.ensureCurrent(generation);
      this.install(generation, verified.doc, verified.dek, envelope);
    });
  }

  private async verify(envelope: EncryptedVault, password: string, failure: string) {
    const provider = this.keyProviders.find(p => p.kind === envelope.key.kind);
    if (!provider) throw new Error('不支援的金鑰保護方案');
    try {
      const raw = await provider.recover(envelope.key, password);
      let dek: CryptoKey;
      try { dek = await importDataKey(raw); }
      finally { raw.fill(0); }
      const doc = fromBytes<VaultDocument>(await open(dek, envelope.data, DATA_CONTEXT));
      if (doc.schemaVersion !== 1 || !Array.isArray(doc.profiles) || !Array.isArray(doc.providers)) {
        throw new Error('資料結構無效');
      }
      return {doc, dek};
    } catch {
      throw new Error(failure);
    }
  }

  read(): VaultDocument {
    if (!this.isUnlocked()) throw new Error('Profile 已鎖定，請先解鎖');
    this.touch();
    return structuredClone(this.doc!);
  }

  /** Persist before exposing modified state, so partial write failures cannot leave stale state. */
  async update(change: (draft: VaultDocument) => void): Promise<void> {
    return this.writeExclusively(async () => {
      if (!this.isUnlocked() || !this.dek || !this.envelope) throw new Error('Profile 已鎖定');
      const key = this.dek;
      const original = this.envelope;
      const next = structuredClone(this.doc!);
      change(next);
      const data = await seal(key, toBytes(next), DATA_CONTEXT);
      if (this.dek !== key) throw new Error('資料庫已鎖定或切換');
      const updated: EncryptedVault = { ...original, data };
      await this.repository.write(updated);
      if (this.dek !== key) return; // A lock during storage I/O must stay in effect.
      this.doc = next;
      this.envelope = updated;
      this.touch();
    });
  }
}
