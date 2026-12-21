import {sha256} from '../photo-service/image.mjs';
import {objectName} from './mybox-storage.mjs';
// Deliberately has no MYBOX write/delete operation. Only explicitly migrated legacy keys qualify.
export async function cleanLegacyObject({object,approvedKeys,mybox,legacy}){
 const {key,hash,bytes}=object;objectName(key);
 if(!/^(photos|documents)\//.test(key)||!approvedKeys.has(key)||!/^[a-f0-9]{64}$/.test(hash)||!Number.isSafeInteger(Number(bytes)))throw Error('cleanup_scope');
 const copy=await mybox.get(key,{managedOnly:true});if(!copy)throw Error('cleanup_copy_missing');
 const copyBytes=new Uint8Array(await new Response(copy.body).arrayBuffer());
 if(copyBytes.length!==Number(bytes)||await sha256(copyBytes)!==hash)throw Error('cleanup_copy_mismatch');
 const old=await legacy.get(key);
 if(old){const oldBytes=new Uint8Array(await new Response(old.body).arrayBuffer());if(oldBytes.length!==Number(bytes)||await sha256(oldBytes)!==hash)throw Error('cleanup_legacy_changed');try{await legacy.remove(key);}catch(e){if(e.status===403)throw Error('cleanup_permission_403');throw e;}}
 if(await legacy.head(key))throw Error('cleanup_still_present');
 return {verified:true,absent:true,alreadyAbsent:!old};
}
