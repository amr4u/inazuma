// Fixed local oracle. Only the adapter's constant vocabulary may leave the device.
const choices=['family_name','given_name','phone','email','address','city'];
const expected=['given_name','family_name','email'];
function field(label,i=0,more={}) {
  return {id:'test-'+i,kind:'text',inputType:'text',label,name:'entry'+i,placeholder:'',
    autocomplete:'',context:'',filled:false,required:true,...more};
}
function snapshot(fields) {
  return {url:'https://fixture.invalid/local-only',title:'Synthetic local-only',fields};
}
function comparison(){
  const page=snapshot(['Name (first)','Name (last)','Contact mail'].map((title,i)=>field(title,i)));
  const schema={id:'synthetic',name:'Synthetic local-only',fields:choices.map(key=>
    ({key,type:'text',label:'local-only '+key}))};
  return {page,schema};
}
module.exports={choices,expected,field,snapshot,comparison};
