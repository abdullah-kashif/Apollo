import { getStore } from '@netlify/blobs';

// Only clear expired Trash entries. A restore or a fresh save changes the ETag.
export default async () => {
  const store = getStore({name:'contacts', consistency:'strong'});
  const cutoff = Date.now() - 30 * 86400000;
  const {blobs} = await store.list();
  for (let offset=0;offset<blobs.length;offset+=15) {
    await Promise.all(blobs.slice(offset,offset+15).map(async ({key}) => {
      const entry = await store.getWithMetadata(key,{type:'json'});
      const when = entry?.data?.deletedAt;
      if (!entry?.etag || !Number.isSafeInteger(when) || when<=0 || when>cutoff) return;
      await store.setJSON(key,{expired:true},{onlyIfMatch:entry.etag});
    }));
  }
};
export const config = {schedule:'0 3 * * *'};
