const RESERVED_DEVICE_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
function safeFilename(name: string): string {
  const cleaned = name
    .replace(/[\x00-\x1f<>:"/\\|?*]/g, "_")
    .replace(/[. ]+$/, "");
  if (!cleaned) return "download";
  const dot = cleaned.indexOf(".");
  const stem = dot === -1 ? cleaned : cleaned.slice(0, dot);
  return RESERVED_DEVICE_RE.test(stem) ? `_${cleaned}` : cleaned;
}
export function download(blob:Blob,name:string){
 const url=URL.createObjectURL(blob),a=document.createElement("a");
 a.href=url;a.download=safeFilename(name);a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
