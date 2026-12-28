import test from 'node:test';
import assert from 'node:assert/strict';
import {loadStack} from './test-support.mjs';

const {K,C,byId,V}=loadStack({today:'2027-01-06'});
const fribourg=C.townCentre('Fribourg');
const marly='Marly pour tous, Rte des Ecoles 32, 1723 Marly, Switzerland';
const withAddress=(id,address)=>({...byId.get(id),events:[{date:'2027-01-06',address}]});

test('the calendar may name the building or abbreviate the same verified postal address',()=>{
  for(const [id,addr] of [['cafe-marly',marly],['aef-villars','Centre d’animation "Le Milieu", Rte de Villars-Vert 26, 1752 Villars-sur-Glâne']]){
    const a=withAddress(id,addr);
    assert.equal(K.onMap(a),true,id);
    const d=C.distanceOf(a,fribourg);
    assert.equal(d.exact,true);
    assert.equal(d.km,C.distanceOf({...a,events:[]},fribourg).km);
    assert.ok(V.mapBox([a]).includes('id="places-map"'));
    assert.equal(a.events[0].address,addr);
  }
});
test('one unresolved or moved session prevents a single exact map point and distance',()=>{
  const a=withAddress('cafe-marly',marly);
  for(const other of ['32A, 1723 Marly','32, 1724 Marly','32, 1723 Other','32, 1723 Marly, France','32, Marly','32, 1723 Marly (to be confirmed)'].map(s=>'Rte des Ecoles '+s).concat(['Address to be confirmed','Rte des Alpes 32, 1723 Marly','Rue A 2, '+marly])){
    const mixed={...a,events:[...a.events,{date:'2027-01-13',address:other}]};
    assert.equal(K.onMap(mixed),false,other);
    assert.equal(C.distanceOf(mixed,fribourg).exact,false,other);
  }
  for(const over of [{geo:null},{geo:{...a.geo,label:'Route des Ecoles 32a 1723 Marly'}},{addressPrecision:'area'},{address:'Address to be confirmed'}])
    assert.equal(K.onMap({...a,...over}),false);
});

test('a floor in a venue name is compatible with a single verified address, not another house or postal code',()=>{
  const address='Fribourg Centre – Restaurant Coop (4e étage), Av. de la Gare 10, 1700 Fribourg';
  const event=address+', Switzerland';
  const a={...withAddress('aef-centre',event), address, geo:{precision:'address',label:'Avenue de la Gare 10 1700 Fribourg'}};
  assert.equal(K.onMap(a),true);
  assert.equal(a.events[0].address,event);
  for(const other of [event.replace('10,','11,'),event.replace('1700','1701'),event.replace('4e étage','Rue du Lac 4'),'Rue du Lac 4, '+event]){
    assert.equal(K.onMap({...a,events:[{address:other}]}),false,other);
  }
});
