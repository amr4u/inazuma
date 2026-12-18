/** No browser, storage, or provider specifics may leak into this contract. */
export type FieldKind = 'text' | 'textarea' | 'select' | 'checkbox' | 'radio' | 'date';

export interface FormOption {
  value: string;
  label: string;
  unavailable?: true;
}

export interface FormField {
  id: string;
  kind: FieldKind;
  inputType: string;
  label: string;
  name: string;
  placeholder: string;
  elementId?: string;
  partyGroup?:number;
  partyConflict?:boolean;
  partyRepeated?:boolean;
  repeatedContact?:boolean;
  captionConflict?:boolean;
  unrelatedPurpose?:boolean;
  section?:number;
  otherContexts?:string[];
  party?:'recipient'|'family'|'unassigned';
  registration?: import('../decision/context').Neighbour[];
  group?: number;
  container?: number;
  position?: number;
  maxLength?: number;
  pattern?: string;
  digitsOnly?: boolean;
  autocomplete: string;
  context: string;
  filled: boolean;
  manuallyCleared?:boolean;
  required: boolean;
  options?: FormOption[];
}

export interface PageSnapshot {
  truncated?: boolean;
  url: string;
  title: string;
  fields: FormField[];
}

export type ProfileFieldType = 'text' | 'secret' | 'boolean' | 'date';

export interface ProfileField {
  disabled?: boolean;
  key: string;
  label: string;
  description?: string;
  type: ProfileFieldType;
  value: string;
}

export interface Profile {
  blockedKeys?:string[]; // Computed for the resolved view only.
  sources?:Partial<Record<import('../profile/sources').SourceKey,string>>;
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
  segmentExact?: boolean[];
  segmentGroup?: string;
}
export interface DecisionPlan {
  fields: FieldDecision[];
  providerId: string;
}

export interface FillAction {
  fieldId: string;
  value: string;
  segmentGroup?: string;
  selectCountry?: string;
  selectCallingCode?: string;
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
  aiUsage?:{month:string;requests:number;tokens:number;unknown:number;limit:number};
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
  | { type:'saveLimit'; limit:number }
  | { type: 'saveProvider'; accountId: string; token?: string }
  | { type: 'preview'; parties?:PartySelection; overwrite?: boolean; cloud?:boolean }
  | { type: 'startSteps'; site:QuickSite }
  | { type: 'stopSteps' }
  | { type: 'stepStatus'; site:QuickSite }
  | { type: 'fillRemembered'; site:QuickSite }
  | { type: 'saveMappings'; token:string; edits:MappingEdit[] }
  | { type: 'forgetSite'; token:string }
  | { type: 'apply'; token:string; ids:string[] }
  | { type: 'undo' };

export type PartySelection=Partial<Record<'recipient'|'family',string>>;
export interface Preview {
  truncated?: boolean;
  token:string;
  origin:string;
  analyzed:number;
  rows:Array<FillAction & {label:string;occupied:boolean;manuallyCleared?:boolean;assisted:boolean;confirmBirthday?:boolean;reviewReason?:string;remembered:boolean}>;
  unfilled:Array<{label:string;reason:string}>;
  mappings:Array<{fieldId:string;label:string;remembered:boolean;key:string|null;nameOnly?:boolean;emailOnly:boolean}>;
  choices:Array<{key:string;label:string}>;
  aiMessage?:string;
  siteCount:number;
}

export type RpcResponse<T = unknown> = { ok: true; data: T } | { ok: false; error: string };
