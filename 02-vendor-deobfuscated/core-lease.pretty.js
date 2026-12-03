const _0x232c16=_0x2181;
(function(_0x398794,_0x4b85c6)
  const _0x4c7892=_0x2181,_0x25bd0f=_0x398794();
  while(!![])
    try
      const _0x1c4f64=-parseInt("46GAKQtP")/0x1*(parseInt("25444RkKyxK")/0x2)+parseInt("3wRMiyF")/0x3*(parseInt("3981724UFKvWz")/0x4)+-parseInt("2640450YrjKCC")/0x5+parseInt("1989216pyGrlQ")/0x6+parseInt("1747557tZSAwr")/0x7*(parseInt("24CTZbkU")/0x8)+parseInt("999oHjBEl")/0x9*(parseInt("36230zFcFpg")/0xa)+-parseInt("9529938kdrgry")/0xb;
      if(_0x1c4f64===_0x4b85c6)break;
      else _0x25bd0f['push'](_0x25bd0f['shift']());
    }
    catch(_0x2914a1)
      _0x25bd0f['push'](_0x25bd0f['shift']());
    }
  }
}
(_0x384a,0x79aed));
function _0x384a()
  const _0x9af369=['Bwf0y2G','zxzLCNK','CMvWBgfJzq','C3rYAw5N','C3vIyxjYyxK','zMvHDhvYzs1VChm','mJy0mdq1mfLYAKTdqW','Aw0TChjVDg9JB2W','AxncDwzMzxi','mZK4mtCYnfvgs3zxEG','BgvUz3rO','C2v0qxv0AfrHzW','B2jQzwn0','mtK4otiXnNb5r3jSuq','mJrdvfPIA1u','zMXVB3i','zgv2','CgfYC2u','y2fWDhvYzq','BM93','ywXSB2m','zNjVBq','Dg9tDhjPBMC','otuYotKZogTKCMDYEq','y3jLyxrL','y29Uy2f0','CMvWzwf0','yxv0B2XPA2u','ywvZlti1nI1Ny20','ndzhquTrDfa','otK5B0HQqKvS','DxrMoa','mJu0ndrsA0T5EeS','zMLUywW','mtC0nZu1n3rAu0f3CG','CgfJA2fNzwq','mZyYmZb6rMngCgC','m3DstwL5rG'];
  _0x384a=function()
    return _0x9af369;
  }
  ;
  return _0x384a();
}
const crypto=require('crypto'),NAMES=["capture","autolike",'pm-editor','live-barrage',"im-protocol","feature-ops"];
let packaged=![],demo=![],opKey=null,keyId='',installedKeyId='',installedRev='',serverRev='',exp=0x0,capPayload='',capSig='',scripts=Object["create"](null),rulesJson='',rulesAt=0x0,rulesRev='',serverRulesRev='';
function configure(_0x2f8dd3=
}
)
  const _0x3928cf=_0x232c16;
  packaged=!!_0x2f8dd3["packaged"],demo=!!_0x2f8dd3['demo'];
}
function b64urlDecode(_0xe0ece)
  const _0x3a74d4=_0x232c16,_0x2d2815=String(_0xe0ece||'');
  if(!_0x2d2815)return Buffer["alloc"](0x0);
  const _0xf07f7f=_0x2d2815["length"]%0x4===0x0?'':'='["repeat"](0x4-_0x2d2815['length']%0x4);
  return Buffer['from'](_0x2d2815["replace"](/-/g,'+')['replace'](/_/g,'/')+_0xf07f7f,'base64');
}
function noteSignedKey(_0xbcf990,_0xd00b0)
  const _0x59a7cf=_0x232c16;
  if(!Buffer["isBuffer"](_0xbcf990)||_0xbcf990["length"]!==0x20)return![];
  const _0x1fd58d=_0xbcf990["toString"]('hex');
  return opKey=_0xbcf990,keyId=_0x1fd58d,exp=Number(_0xd00b0)||0x0,!![];
}
function noteCap(_0x16e32b,_0x13b47e)
  capPayload=String(_0x16e32b||''),capSig=String(_0x13b47e||'');
}
function noteKitRev(_0x4f1afc)
  serverRev=String(_0x4f1afc||'');
}
function noteRulesRev(_0x36c126)
  const _0x1ec3fd=String(_0x36c126||'');
  if(!_0x1ec3fd)return;
  _0x1ec3fd!==serverRulesRev&&(serverRulesRev=_0x1ec3fd,rulesRev&&rulesRev!==_0x1ec3fd&&(rulesJson='',rulesAt=0x0));
}
function rulesFresh()
  if(!packaged||demo)return!![];
  if(!rulesJson)return![];
  if(serverRulesRev&&rulesRev!==serverRulesRev)return![];
  return Date['now']()-rulesAt<0x3a98;
}
function installRules(_0x4db862)
  const _0x4dad9e=_0x232c16;
  if(!opKey)return![];
  const _0x427735=Buffer["from"](String(_0x4db862||''),'base64');
  if(_0x427735["length"]<0x1d)return![];
  const _0x47f495=_0x427735['subarray'](0x0,0xc),_0x3ecd1f=_0x427735['subarray'](0xc,0x1c),_0x240aff=_0x427735['subarray'](0x1c),_0x3830fc=crypto['createDecipheriv']("aes-256-gcm",opKey,_0x47f495);
  _0x3830fc["setAuthTag"](_0x3ecd1f);
  const _0x16a771=Buffer["concat"]([_0x3830fc['update'](_0x240aff),_0x3830fc['final']()])['toString']("utf8"),_0x369861=JSON["parse"](_0x16a771);
  if(!_0x369861||typeof _0x369861!=="object"||!_0x369861["autolike"]||!_0x369861['pmEditor']||!_0x369861["capture"])return![];
  return rulesJson=JSON['stringify'](_0x369861),rulesAt=Date["now"](),rulesRev=serverRulesRev,!![];
}
function rulesLiteral()
  return rulesJson||'';
}
function rulesStamp()
  return rulesRev||serverRulesRev||'';
}
function capFields()
  if(!capPayload||!capSig)return
  }
  ;
  return
    'cap_payload':capPayload,'cap_sig':capSig
  }
  ;
}
function needsKit()
  if(!packaged||demo)return![];
  if(serverRev&&serverRev!==installedRev)return!![];
  return!installedKeyId||installedKeyId!==keyId;
}
function installPack(_0x1d7510)
  const _0x5b49c4=_0x232c16;
  if(!opKey)return![];
  const _0x150d55=Buffer["from"](String(_0x1d7510||''),'base64');
  if(_0x150d55["length"]<0x1d)return![];
  const _0x745ce2=_0x150d55['subarray'](0x0,0xc),_0x1fa5ca=_0x150d55["subarray"](0xc,0x1c),_0x281ee0=_0x150d55['subarray'](0x1c),_0x33c4c3=crypto['createDecipheriv']('aes-256-gcm',opKey,_0x745ce2);
  _0x33c4c3['setAuthTag'](_0x1fa5ca);
  const _0x3bf02f=Buffer['concat']([_0x33c4c3['update'](_0x281ee0),_0x33c4c3["final"]()])["toString"]('utf8'),_0x5ef8f9=JSON['parse'](_0x3bf02f),_0x49f6a0=Object['create'](null);
  for(const _0x311ca8 of NAMES)
    if(typeof _0x5ef8f9[_0x311ca8]!=="string"||!_0x5ef8f9[_0x311ca8])return![];
    _0x49f6a0[_0x311ca8]=_0x5ef8f9[_0x311ca8];
  }
  return scripts=_0x49f6a0,installedKeyId=keyId,installedRev=serverRev,!![];
}
function script(_0x4374be)
  return scripts[_0x4374be]||'';
}
function _0x2181(_0x48087a,_0x40af50)
  _0x48087a=_0x48087a-0x1f1;
  const _0x384aa0=_0x384a();
  let _0x2181e3=_0x384aa0[_0x48087a];
  if(_0x2181['hyKWrr']===undefined)
    var _0x52e78e=function(_0x42ad97)
      const _0x31298b='abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/=';
      let _0x2f8dd3='',_0xe0ece='';
      for(let _0x2d2815=0x0,_0xf07f7f,_0xbcf990,_0xd00b0=0x0;
      _0xbcf990=_0x42ad97['charAt'](_0xd00b0++);
      ~_0xbcf990&&(_0xf07f7f=_0x2d2815%0x4?_0xf07f7f*0x40+_0xbcf990:_0xbcf990,_0x2d2815++%0x4)?_0x2f8dd3+=String['fromCharCode'](0xff&_0xf07f7f>>(-0x2*_0x2d2815&0x6)):0x0)
        _0xbcf990=_0x31298b['indexOf'](_0xbcf990);
      }
      for(let _0x1fd58d=0x0,_0x16e32b=_0x2f8dd3['length'];
      _0x1fd58d<_0x16e32b;
      _0x1fd58d++)
        _0xe0ece+='%'+('00'+_0x2f8dd3['charCodeAt'](_0x1fd58d)['toString'](0x10))['slice'](-0x2);
      }
      return decodeURIComponent(_0xe0ece);
    }
    ;
    _0x2181['pySGQG']=_0x52e78e,_0x2181['LDCmAt']=
    }
    ,_0x2181['hyKWrr']=!![];
  }
  const _0x900d5c=_0x384aa0[0x0],_0x3cb56e=_0x48087a+_0x900d5c,_0x14d6d2=_0x2181['LDCmAt'][_0x3cb56e];
  return!_0x14d6d2?(_0x2181e3=_0x2181['pySGQG'](_0x2181e3),_0x2181['LDCmAt'][_0x3cb56e]=_0x2181e3):_0x2181e3=_0x14d6d2,_0x2181e3;
}
function kitStamp()
  const _0x508be1=_0x232c16;
  if(!packaged||demo)return "dev";
  return installedKeyId+'|'+installedRev;
}
function cardMark()
  const _0x2d8f8e=_0x232c16;
  for(const _0x57a68c of NAMES)
    const _0x561d12=String(script(_0x57a68c)||'')["match"](/WK1:([0-9a-f]
      16
    }
    )/);
    if(_0x561d12)return _0x561d12[0x1];
  }
  return'';
}
function ready()
  const _0x4372fa=_0x232c16;
  if(!packaged||demo)return!![];
  if(!opKey||!(exp>Math["floor"](Date['now']()/0x3e8)))return![];
  return NAMES["every"](_0x46e898=>!!scripts[_0x46e898]);
}
function clear()
  const _0x199da8=_0x232c16;
  opKey=null,keyId='',installedKeyId='',installedRev='',serverRev='',exp=0x0,capPayload='',capSig='',scripts=Object["create"](null),rulesJson='',rulesAt=0x0,rulesRev='',serverRulesRev='';
}
module['exports']=
  'NAMES':NAMES,'configure':configure,'b64urlDecode':b64urlDecode,'noteSignedKey':noteSignedKey,'noteCap':noteCap,'noteKitRev':noteKitRev,'noteRulesRev':noteRulesRev,'capFields':capFields,'needsKit':needsKit,'installPack':installPack,'installRules':installRules,'rulesFresh':rulesFresh,'rulesLiteral':rulesLiteral,'rulesStamp':rulesStamp,'script':script,'kitStamp':kitStamp,'cardMark':cardMark,'ready':ready,'clear':clear
}
;