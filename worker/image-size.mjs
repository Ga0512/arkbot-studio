function exifOrientation(bytes,start,end){
  try{if(bytes.toString('ascii',start,start+6)!=='Exif\0\0')return 1;const t=start+6,little=bytes.toString('ascii',t,t+2)==='II',u16=p=>little?bytes.readUInt16LE(p):bytes.readUInt16BE(p),u32=p=>little?bytes.readUInt32LE(p):bytes.readUInt32BE(p);if(u16(t+2)!==42)return 1;const ifd=t+u32(t+4),count=u16(ifd);for(let i=0;i<Math.min(count,256);i++){const p=ifd+2+i*12;if(p+12>end)break;if(u16(p)===274&&u16(p+2)===3&&u32(p+4)===1)return u16(p+8);}}catch{}return 1;
}
/** Read upload dimensions only. No image decoding, network or file access. */
export function imageSize(input){
  const bytes=Buffer.from(input);let width,height,orientation=1;
  try{
    if(bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))){width=bytes.readUInt32BE(16);height=bytes.readUInt32BE(20);}
    else if(bytes.length>=4&&bytes[0]===255&&bytes[1]===216){let p=2;for(let n=0;p+4<bytes.length&&n<400;n++){if(bytes[p++]!==255)break;while(bytes[p]===255)p++;const marker=bytes[p++];if(marker===218||marker===217)break;if(marker===216||marker>=208&&marker<=215)continue;const length=bytes.readUInt16BE(p);if(length<2||p+length>bytes.length)break;if(marker===225)orientation=exifOrientation(bytes,p+2,p+length);if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)&&length>=7){height=bytes.readUInt16BE(p+3);width=bytes.readUInt16BE(p+5);}p+=length;}}
    else if(bytes.length>=30&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'){
      const type=bytes.toString('ascii',12,16);if(type==='VP8X'){width=1+bytes.readUIntLE(24,3);height=1+bytes.readUIntLE(27,3);}else if(type==='VP8L'&&bytes[20]===47){const bits=bytes.readUInt32LE(21);width=1+(bits&16383);height=1+((bits>>>14)&16383);}else if(type==='VP8 '&&bytes[23]===157&&bytes[24]===1&&bytes[25]===42){width=bytes.readUInt16LE(26)&16383;height=bytes.readUInt16LE(28)&16383;}
    }
  }catch{return null;}
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>32768||height>32768)return null;
  if([5,6,7,8].includes(orientation))[width,height]=[height,width];return {width,height,aspect:width/height};
}
