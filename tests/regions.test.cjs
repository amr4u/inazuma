const test=require('node:test');
const assert=require('node:assert/strict');
const {countryValue}=require('../.test-dist/src/decision/regions.js');
const option=(value,label,unavailable)=>({value,label,...(unavailable?{unavailable:true}:{})});
const select=(...options)=>({kind:'select',options});

test('Japan and Taiwan country names select unique agreeing codes or opaque values',()=>{
  const f=select(option('392','日本国'),option('TWN','臺灣'),option('US','United States'));
  assert.equal(countryValue(f,'JPN'),'392');
  assert.equal(countryValue(f,'台湾'),'TWN');
  assert.equal(countryValue(f,'USA'),'US');
  assert.equal(countryValue(select(),'JP'),'JP','retain support for delayed select population');
});
test('Recognized country disagreement, duplicate and unavailable controls abstain',()=>{
  for(const f of [
    select(option('JP','台灣')),
    select(option('TW','日本国')),
    select(option('TWN','台灣',true)),
    select(option('TWN','台灣'),option('TW','Taiwan')),
    select(option('101','其他',true),option('101','臺灣')),
  ])assert.equal(countryValue(f,'TW'),undefined);
  assert.equal(countryValue(select(option('JP','台灣')),'JP'),undefined);
});
