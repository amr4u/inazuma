/** No browser, storage, or provider specifics may leak into this contract. */
export type FieldKind = 'text' | 'textarea' | 'select' | 'checkbox' | 'radio' | 'date';

export interface FormOption {
  value: string;
  label: string;
}

export interface FormField {
  id: string;
  kind: FieldKind;
  inputType: string;
  label: string;
  name: string;
  placeholder: string;
  elementId?: string;
  group?: number;
  container?: number;
  position?: number;
  maxLength?: number;
  pattern?: string;
  digitsOnly?: boolean;
  autocomplete: string;
  context: string;
  filled: boolean;
  required: boolean;
  options?: FormOption[];
}

export interface PageSnapshot {
  url: string;
  title: string;
  fields: FormField[];
}

export type ProfileFieldType = 'text' | 'secret' | 'boolean' | 'date';

export interface ProfileField {
  key: string;
  label: string;
  description?: string;
  type: ProfileFieldType;
  value: string;
}

export interface Profile {
  id: string;
  name: string;
  fields: ProfileField[];
}

export interface ProfileSummary { id: string; name: string; fieldCount: number }
export type ProfileFieldSchema = Omit<ProfileField, 'value'>;
export interface ProfileSchema { id: string; name: string; fields: ProfileFieldSchema[] }

export interface FieldDecision {
  fieldId: string;
  profileKey: string | null;
  score?: number;
  segmentWidths?: number[];
}
export interface DecisionPlan {
  fields: FieldDecision[];
  providerId: string;
}

export interface FillAction {
  fieldId: string;
  value: string;
}
export interface FillReport {
  applied: number;
  skipped: number;
  details: string[];
}

export interface ProviderConfig {
  id: string;
  kind: 'cloudflare-clef-omni';
  accountId: string;
  token: string;
}

export interface SiteMapping {
  origin:string;
  profileId:string;
  fingerprint:string;
  key:string|null; // null is an explicit, persistent "skip"
}
export interface MappingEdit { fieldId:string; key:string|null }

export interface VaultDocument {
  siteMappings?: SiteMapping[];
  schemaVersion: 1;
  profiles: Profile[];
  activeProfileId: string | null;
  providers: ProviderConfig[];
  activeProviderId: string | null;
}

export interface StepStatus { expires:number; applied:number; skipped:number; batches:number }
export interface QuickSite { origin:string; profileId:string; tab:number }

export type RpcRequest =
  | { type: 'status' }
  | { type: 'createVault'; password: string }
  | { type: 'exportVault' }
  | { type: 'importVault'; envelope: unknown; password: string }
  | { type: 'unlock'; password: string }
  | { type: 'lock' }
  | { type: 'listProfiles' }
  | { type: 'getProfile'; id: string }
  | { type: 'saveProfile'; profile: Profile }
  | { type: 'removeProfile'; id: string }
  | { type: 'selectProfile'; id: string }
  | { type: 'getProvider' }
  | { type: 'saveProvider'; accountId: string; token?: string }
  | { type: 'preview'; overwrite?: boolean; cloud?:boolean }
  | { type: 'startSteps'; site:QuickSite }
  | { type: 'stopSteps' }
  | { type: 'stepStatus'; site:QuickSite }
  | { type: 'fillRemembered'; site:QuickSite }
  | { type: 'saveMappings'; token:string; edits:MappingEdit[] }
  | { type: 'forgetSite'; token:string }
  | { type: 'apply'; token:string; ids:string[] }
  | { type: 'undo' };

export interface Preview {
  token:string;
  origin:string;
  analyzed:number;
  rows:Array<{fieldId:string;label:string;value:string;occupied:boolean;assisted:boolean;remembered:boolean}>;
  mappings:Array<{fieldId:string;label:string;remembered:boolean;key:string|null;emailOnly:boolean}>;
  choices:Array<{key:string;label:string}>;
  siteCount:number;
}

export type RpcResponse<T = unknown> = { ok: true; data: T } | { ok: false; error: string };
