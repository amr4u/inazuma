import type {FormField} from '../common/types';

// A veto for AI suggestions, not authority to fill a field. The words in
// hints are fixed, never substrings copied from a site. A neighbouring field,
// placeholder, required flag or identifier cannot supply a missing word.
export function suggestionEvidence(field:FormField){
  if(field.kind!=='text'||field.inputType!=='text')return;
  const label=field.label.normalize('NFKC').toLowerCase()
    .replace(/[\s(),:/*._-]+/g,' ').trim().replace(/^your /,'');
  if(/^name (?:first|given|forename)$/.test(label))
    return {key:'given_name',hints:['first','name']};
  if(/^name (?:last|family|surname)$/.test(label))
    return {key:'family_name',hints:['last','name']};
  if(/^(?:contact mail|mail for contact)$/.test(label))
    return {key:'email',hints:['contact','mail']};
}
