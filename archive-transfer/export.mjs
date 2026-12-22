import {sha256} from '../photo-service/image.mjs';
export const TABLES=Object.freeze({lm_import_rows:'id',lm_onenote_pages:'id',lm_kakao_shared_messages:'id'});
// Stream pages through gzip: only one DB page and the small compressed result stay in memory.
export async function buildArchive({table,readPage,readVersion,storage,publish}){
 const key=TABLES[table];if(!key)throw Error('archive_table');
 const version=await readVersion(table);if(!Number.isSafeInteger(Number(version)))throw Error('archive_version');
 let count=0,cursor=0,rawBytes=0,first=true,after=null;const seen=new Set();const enc=new TextEncoder();
 const stream=new ReadableStream({async start(controller){try{
  const emit=s=>{const b=enc.encode(s);rawBytes+=b.length;controller.enqueue(b);};
  emit('{"format":"landmaker-archive-v1","table":'+JSON.stringify(table)+',"version":'+version+',"rows":[');
  for(;;){const rows=await readPage(table,key,after);if(!Array.isArray(rows))throw Error('archive_rows');
   for(const row of rows){const id=String(row[key]??'');if(!id||seen.has(id))throw Error('archive_order');seen.add(id);after=id;cursor=Math.max(cursor,Number(row.revision)||0);emit((first?'':',')+JSON.stringify(row));first=false;count++;}
   if(rows.length<1000)break;
  }
  emit('],"cursor":'+cursor+'}');controller.close();
 }catch(e){controller.error(e);}}});
 const bytes=new Uint8Array(await new Response(stream.pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
 if(await readVersion(table)!==version)throw Error('archive_changed');
 const digest=await sha256(bytes),objectKey='backups/archive-'+table+'-v'+version+'-'+digest+'.json.gz';
 await storage.put(objectKey,bytes);
 if(await readVersion(table)!==version)throw Error('archive_changed');
 const metadata={blob_version:version,blob_key:objectKey,sha256:digest,bytes:bytes.length,raw_bytes:rawBytes,row_count:count,cursor,blob_updated_at:new Date().toISOString()};
 if(!await publish(table,version,metadata))throw Error('archive_changed');
 return {ok:true,table,version,rows:count,bytes:bytes.length,rawBytes};
}
