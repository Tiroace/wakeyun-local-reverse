'use strict';
const _0x329949=_0x5c83;
(function(_0x4886a8,_0x1065e9)
  const _0x367d1e=_0x5c83,_0xbbe5c7=_0x4886a8();
  while(!![])
    try
      const _0x387586=parseInt("374575tHQnNg")/0x1+-parseInt("1961678iMzDPw")/0x2+-parseInt("42786KMmvru")/0x3+-parseInt("405840aLBHzD")/0x4+parseInt("754475GyYiEt")/0x5+parseInt("1194vEOpfp")/0x6*(parseInt("6678DqJrjD")/0x7)+parseInt("167784FbmRsV")/0x8*(parseInt("396ngkFaR")/0x9);
      if(_0x387586===_0x1065e9)break;
      else _0xbbe5c7['push'](_0xbbe5c7['shift']());
    }
    catch(_0x55efdb)
      _0xbbe5c7['push'](_0xbbe5c7['shift']());
    }
  }
}
(_0x4e7a,0x8437f));
function _0x5c83(_0x65a612,_0x362252)
  _0x65a612=_0x65a612-0x1bb;
  const _0x4e7aa8=_0x4e7a();
  let _0x5c83b3=_0x4e7aa8[_0x65a612];
  if(_0x5c83['NupLwV']===undefined)
    var _0x22fb45=function(_0x308ce7)
      const _0x4a7aaf='abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/=';
      let _0x1b1525='',_0x39f665='';
      for(let _0x19b172=0x0,_0x1aefe7,_0x3d5335,_0x4335f4=0x0;
      _0x3d5335=_0x308ce7['charAt'](_0x4335f4++);
      ~_0x3d5335&&(_0x1aefe7=_0x19b172%0x4?_0x1aefe7*0x40+_0x3d5335:_0x3d5335,_0x19b172++%0x4)?_0x1b1525+=String['fromCharCode'](0xff&_0x1aefe7>>(-0x2*_0x19b172&0x6)):0x0)
        _0x3d5335=_0x4a7aaf['indexOf'](_0x3d5335);
      }
      for(let _0x1e017b=0x0,_0x5c7bf4=_0x1b1525['length'];
      _0x1e017b<_0x5c7bf4;
      _0x1e017b++)
        _0x39f665+='%'+('00'+_0x1b1525['charCodeAt'](_0x1e017b)['toString'](0x10))['slice'](-0x2);
      }
      return decodeURIComponent(_0x39f665);
    }
    ;
    _0x5c83['GyGDuk']=_0x22fb45,_0x5c83['OVCrUW']=
    }
    ,_0x5c83['NupLwV']=!![];
  }
  const _0x4a5a5e=_0x4e7aa8[0x0],_0x45cd3f=_0x65a612+_0x4a5a5e,_0x56e6cd=_0x5c83['OVCrUW'][_0x45cd3f];
  return!_0x56e6cd?(_0x5c83b3=_0x5c83['GyGDuk'](_0x5c83b3),_0x5c83['OVCrUW'][_0x45cd3f]=_0x5c83b3):_0x5c83b3=_0x56e6cd,_0x5c83b3;
}
const crypto=require("crypto"),fs=require('fs'),path=require("path"),cache=new Map();
let packagedFetcher=null;
function setPackagedFetcher(_0x1b1525)
  packagedFetcher=typeof _0x1b1525==='function'?_0x1b1525:null;
}
function _0x4e7a()
  const _0x3ad804=['Dg9mB3DLCKnHC2u','zxH0CMfrDwvYEq','mty3nZG0rMjTuNnw','z2v0','EhnHy2S','zgv2AwnLswq','CMvWBgfJzq','mte5nhzft3bMCa','nJy3oerXsNjQra','Cgf0Aa','AM9PBG','AgfZ','mZK2BMDRrMfs','nda1odqWyuXcshPe','C2v0','nZu0ndC1r3LzAuv0','zNbPza','Agv4','zxHWB3j0CW','EgfHy2S','ywLK','ywrK','yxbWs2v5','mZC0ntC1DeHrBK5N','ywnJzxnZlwTLEs5QC29U','ywnJzxnZs2v5','C2fSDa','mtK2mty3ogLnEKrqDW','DxbKyxrL','zgv2AwnLx3bSyxrMB3jT','DhjPBq','y3j5ChrV','D2vI','EhnXB3m','ywnJzxnZx2TLEq','zw50CMLLCW','C2XPy2u','D3nZoI8VzNjVBNrPzxiTAw0Uzg91EwLUlMnVBs93CY92mG','DxrMoa','DgvZDa','C3rYAw5N','yMfZzvvYBa','zNDZxZeUmc4W','ndi3odzltw12CNu','y3jLyxrLsgfZAa'];
  _0x4e7a=function()
    return _0x3ad804;
  }
  ;
  return _0x4e7a();
}
function devParts()
  const _0x22ad87=_0x329949;
  try
    const _0x39f665=path["join"](__dirname,'..','server-files',"access-key.json"),_0x19b172=JSON['parse'](fs['readFileSync'](_0x39f665,"utf8"));
    if(!_0x19b172||!_0x19b172["appKey"]||!_0x19b172["salt"])return null;
    return _0x19b172;
  }
  catch(_0x1aefe7)
    return null;
  }
}
function computeFromParts(_0x3d5335,_0x4335f4)
  const _0x586e77=_0x329949,_0x1e017b=String(_0x3d5335==null?'':_0x3d5335)['trim']();
  if(!_0x1e017b||!_0x4335f4||!_0x4335f4['appKey']||!_0x4335f4["salt"])return'';
  return crypto["createHash"]('md5')["update"](''+_0x4335f4['appKey']+_0x1e017b+_0x4335f4["salt"],'utf8')['digest']("hex");
}
function computeAccessKey(_0x5c7bf4)
  const _0x33c035=_0x329949,_0x3e4d99=String(_0x5c7bf4==null?'':_0x5c7bf4)["trim"]();
  if(!_0x3e4d99)return'';
  return cache["get"](_0x3e4d99)||'';
}
async function resolveAccessKey(_0x5e4e2f)
  const _0x556a77=_0x329949,_0x23a184=String(_0x5e4e2f==null?'':_0x5e4e2f)['trim']();
  if(!_0x23a184)return'';
  if(cache['has'](_0x23a184))return cache['get'](_0x23a184);
  let _0x4b3e58='';
  if(packagedFetcher)try
    _0x4b3e58=String(await packagedFetcher(_0x23a184)||'');
  }
  catch(_0x2fbbd9)
    _0x4b3e58='';
  }
  else _0x4b3e58=computeFromParts(_0x23a184,devParts());
  if(/^[a-f0-9]
    32
  }
  $/i["test"](_0x4b3e58))return _0x4b3e58=_0x4b3e58["toLowerCase"](),cache["set"](_0x23a184,_0x4b3e58),_0x4b3e58;
  return'';
}
function buildFrontierImWsUrl(_0x1e20e2=
}
)
  const _0xc00397=_0x329949,_0x53954e=String(_0x1e20e2["deviceId"]==null?'':_0x1e20e2["deviceId"])['trim'](),_0x555b7e=String(_0x1e20e2["accessKey"]||computeAccessKey(_0x53954e)||'')["trim"]();
  if(!_0x555b7e)return'';
  const _0x16272e=String(_0x1e20e2["baseUrl"]||"wss://frontier-im.douyin.com/ws/v2")["replace"](/\?.*$/,''),_0x2e1af0=
  }
  ,_0x394b06=_0x1e20e2["extraQuery"];
  if(_0x394b06 instanceof URLSearchParams)
    for(const [_0x22540c,_0xdbbda5]of _0x394b06['entries']())_0x2e1af0[_0x22540c]=_0xdbbda5;
  }
  else
    if(_0x394b06&&typeof _0x394b06==='object')Object['assign'](_0x2e1af0,_0x394b06);
    else
      if(typeof _0x394b06==="string"&&_0x394b06['trim']())
        const _0x238196=new URLSearchParams(_0x394b06['startsWith']('?')?_0x394b06["slice"](0x1):_0x394b06);
        for(const [_0x273e76,_0x5a2382]of _0x238196["entries"]())_0x2e1af0[_0x273e76]=_0x5a2382;
      }
    }
  }
  const _0x12b7d6=/^(token|identity_token|identityToken|sdk_version)$/i,_0x1ce0bf=new URLSearchParams(),_0x4ef182=[["device_platform",_0x2e1af0["device_platform"]||"web"],['version_code',_0x2e1af0['version_code']||"fws_1.0.0"],["access_key",_0x555b7e],["fpid",_0x2e1af0['fpid']!=null?_0x2e1af0["fpid"]:'9'],["aid",_0x2e1af0["aid"]||'6383'],['device_id',_0x53954e],["xsack",_0x2e1af0["xsack"]!=null?_0x2e1af0['xsack']:'0'],['xaack',_0x2e1af0["xaack"]!=null?_0x2e1af0['xaack']:'0'],['xsqos',_0x2e1af0["xsqos"]!=null?_0x2e1af0['xsqos']:'0']],_0x5ba796=new Set();
  for(const [_0x380d0b,_0xeab27b]of _0x4ef182)
    if(_0xeab27b==null||_0xeab27b==='')continue;
    _0x1ce0bf['set'](_0x380d0b,String(_0xeab27b)),_0x5ba796["add"](_0x380d0b);
  }
  for(const [_0x228b07,_0x1ffcce]of Object["entries"](_0x2e1af0))
    if(!_0x228b07||_0x1ffcce==null||_0x5ba796["has"](_0x228b07)||_0x12b7d6["test"](_0x228b07)||_0x228b07==="access_key")continue;
    _0x1ce0bf['set'](_0x228b07,String(_0x1ffcce));
  }
  return _0x16272e+'?'+_0x1ce0bf['toString']();
}
module["exports"]=
  'setPackagedFetcher':setPackagedFetcher,'computeAccessKey':computeAccessKey,'resolveAccessKey':resolveAccessKey,'buildFrontierImWsUrl':buildFrontierImWsUrl
}
;