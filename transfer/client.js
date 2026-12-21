(function(root){'use strict';
const clone=x=>JSON.parse(JSON.stringify(x));
function apply(snapshot,result){
 if(!Number.isSafeInteger(result?.version))throw Error('서버 버전 확인 실패');
 if(result.data)return {version:result.version,data:clone(result.data)};
 if(!snapshot?.data||!Number.isSafeInteger(snapshot.version))throw Error('기준 사본이 없습니다.');
 if(result.unchanged){if(result.version!==snapshot.version)throw Error('기준 버전 불일치');return {version:snapshot.version,data:clone(snapshot.data)}}
 if(result.baseVersion!==snapshot.version||!Array.isArray(result.patches))throw Error('변경 내역 기준 불일치');
 const data=clone(snapshot.data);let version=snapshot.version;
 for(const batch of result.patches){if(batch.version!==version+1||!Array.isArray(batch.patch))throw Error('변경 내역 누락');for(const patch of batch.patch){const key=patch.key;if(typeof key!=='string'||['__proto__','constructor','prototype'].includes(key))throw Error('변경 항목 오류');if(patch.kind==='set'){if(patch.present)data[key]=clone(patch.value);else delete data[key]}else if(patch.kind==='rows'){if(!Array.isArray(data[key]))throw Error('목록 기준 오류');const map=new Map(data[key].map(row=>[String(row.id),row]));for(const id of patch.remove)map.delete(String(id));for(const row of patch.upserts)map.set(String(row.id),clone(row));if(patch.order){if(patch.order.length!==map.size||new Set(patch.order.map(String)).size!==map.size)throw Error('목록 순서 오류');data[key]=patch.order.map(id=>{if(!map.has(String(id)))throw Error('목록 항목 누락');return map.get(String(id))})}else data[key]=[...map.values()]}else throw Error('변경 형식 오류')}version=batch.version}
 if(version!==result.version)throw Error('최종 버전 불일치');return {version,data};
}
const memory=new Map();
async function cache(key,value){if(value)memory.set(key,value);if(typeof indexedDB==='undefined')return value||memory.get(key);let db;try{db=await new Promise((resolve,reject)=>{const req=indexedDB.open('landmaker-transfer-cache-v1',1);req.onupgradeneeded=()=>req.result.createObjectStore('snapshots');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});return await new Promise((resolve,reject)=>{const tx=db.transaction('snapshots',value?'readwrite':'readonly'),s=tx.objectStore('snapshots'),req=value?s.put(value,key):s.get(key);tx.oncomplete=()=>resolve(value||req.result||memory.get(key));tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}catch{return value||memory.get(key)}finally{db?.close()}}
const api={apply,cache};root.LMTransfer=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);
