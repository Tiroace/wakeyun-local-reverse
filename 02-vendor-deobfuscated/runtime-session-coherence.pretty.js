const _0x5c5722=_0x545e;
(function(_0x4e7ef5,_0x4fb133)
  const _0x238c59=_0x545e,_0x572ece=_0x4e7ef5();
  while(!![])
    try
      const _0x3270e6=parseInt("1693425HRebRQ")/0x1+parseInt("1743120wSiWvd")/0x2+-parseInt("1137522idxVOd")/0x3*(-parseInt("20JHODXW")/0x4)+-parseInt("339670YhiCgh")/0x5+-parseInt("5046miUalG")/0x6+parseInt("7ezcjMy")/0x7*(parseInt("7696984TXQgMD")/0x8)+-parseInt("2634399cIDSGy")/0x9*(parseInt("150VUPGco")/0xa);
      if(_0x3270e6===_0x4fb133)break;
      else _0x572ece['push'](_0x572ece['shift']());
    }
    catch(_0x388bb3)
      _0x572ece['push'](_0x572ece['shift']());
    }
  }
}
(_0x5de2,0xeb3d2));
const crypto=require("crypto");
let _beat=
  'digest':'','lastOkAt':0x0,'seq':0x0
}
;
function _hmacSeal(_0x2349bc,_0x29d8fd,_0x50ff8c,_0x1b80f7)
  const _0x2261aa=_0x5c5722;
  if(!_0x2349bc?.["key"]||!_0x2349bc?.['sessionToken']||!_0x1b80f7)return'';
  const _0x267c51=_0x2349bc["key"]+'|'+_0x2349bc["sessionToken"]+'|'+(_0x2349bc["expireAt"]||'')+'|'+_0x29d8fd+'|'+_0x50ff8c;
  return crypto['createHmac']('sha256',_0x1b80f7)['update'](_0x267c51)['digest']('hex')['slice'](0x0,0x1c);
}
function sealRuntimeSessionBeat(_0x493870,_0x5722ef,_0x11f11b)
  const _0x58d944=(_beat['seq']||0x0)+0x1,_0x156040=_hmacSeal(_0x493870,_0x5722ef,_0x58d944,_0x11f11b);
  _beat=
    'digest':_0x156040,'lastOkAt':_0x5722ef,'seq':_0x58d944
  }
  ;
}
function clearRuntimeSessionBeat()
  _beat=
    'digest':'','lastOkAt':0x0,'seq':0x0
  }
  ;
}
function _sealMatches(_0x39cd60)
  const _0x392868=_0x5c5722;
  if(!_beat["digest"]||!_beat["lastOkAt"])return![];
  if(_0x39cd60["lastOkAt"]!==_beat["lastOkAt"])return![];
  const _0xba2568=_hmacSeal(_0x39cd60["saved"],_0x39cd60["lastOkAt"],_beat['seq'],_0x39cd60["cipherKey"]);
  return _0xba2568===_beat['digest'];
}
function _offlineOk(_0x35052d)
  const _0x8a3977=_0x5c5722;
  return _0x35052d["lastOkAt"]>0x0&&Date["now"]()-_0x35052d["lastOkAt"]<=_0x35052d["offlineGraceMs"];
}
function _0x545e(_0x36e421,_0x1ae05d)
  _0x36e421=_0x36e421-0x1b4;
  const _0x5de229=_0x5de2();
  let _0x545eed=_0x5de229[_0x36e421];
  if(_0x545e['jfxpwx']===undefined)
    var _0x36791f=function(_0x251c2a)
      const _0x405d8d='abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/=';
      let _0x2349bc='',_0x29d8fd='';
      for(let _0x50ff8c=0x0,_0x1b80f7,_0x267c51,_0x493870=0x0;
      _0x267c51=_0x251c2a['charAt'](_0x493870++);
      ~_0x267c51&&(_0x1b80f7=_0x50ff8c%0x4?_0x1b80f7*0x40+_0x267c51:_0x267c51,_0x50ff8c++%0x4)?_0x2349bc+=String['fromCharCode'](0xff&_0x1b80f7>>(-0x2*_0x50ff8c&0x6)):0x0)
        _0x267c51=_0x405d8d['indexOf'](_0x267c51);
      }
      for(let _0x5722ef=0x0,_0x11f11b=_0x2349bc['length'];
      _0x5722ef<_0x11f11b;
      _0x5722ef++)
        _0x29d8fd+='%'+('00'+_0x2349bc['charCodeAt'](_0x5722ef)['toString'](0x10))['slice'](-0x2);
      }
      return decodeURIComponent(_0x29d8fd);
    }
    ;
    _0x545e['RnnqSI']=_0x36791f,_0x545e['EqqYVs']=
    }
    ,_0x545e['jfxpwx']=!![];
  }
  const _0x4340f8=_0x5de229[0x0],_0x48d47b=_0x36e421+_0x4340f8,_0x37e20e=_0x545e['EqqYVs'][_0x48d47b];
  return!_0x37e20e?(_0x545eed=_0x545e['RnnqSI'](_0x545eed),_0x545e['EqqYVs'][_0x48d47b]=_0x545eed):_0x545eed=_0x37e20e,_0x545eed;
}
function _strictHeartbeatOk(_0x589929)
  const _0xf38e7c=_0x5c5722;
  return _0x589929['lastOkAt']>0x0&&Date["now"]()-_0x589929["lastOkAt"]<=_0x589929['heartbeatStaleMs'];
}
function coherenceForMainEntry(_0x59ac3c)
  const _0x4853a7=_0x5c5722;
  if(_0x59ac3c["isDemo"])return!![];
  if(_0x59ac3c['revoked'])return![];
  const _0x238aba=_0x59ac3c["saved"];
  if(!_0x238aba?.['key']||!_0x238aba?.['sessionToken'])return![];
  if(!_0x59ac3c["sessionValid"])return![];
  if(!_offlineOk(_0x59ac3c))return![];
  return _sealMatches(_0x59ac3c);
}
function coherenceForCapturePipe(_0x28be54)
  const _0x2a2b4e=_0x5c5722;
  if(_0x28be54["isDemo"])return!![];
  if(!_0x28be54['sessionValid']||_0x28be54['revoked'])return![];
  if(!_0x28be54['saved']?.["sessionToken"])return![];
  if(!_sealMatches(_0x28be54))return![];
  return _offlineOk(_0x28be54);
}
function coherenceForPmOutbound(_0x28e778)
  const _0x28e592=_0x5c5722;
  if(_0x28e778["isDemo"])return!![];
  if(_0x28e778['revoked'])return![];
  if(!_0x28e778["saved"]?.["key"])return![];
  if(!_strictHeartbeatOk(_0x28e778))return![];
  if(!_sealMatches(_0x28e778))return![];
  return _0x28e778["sessionValid"];
}
function coherenceForDmsLatch(_0x15cf0f)
  const _0x2b07bc=_0x5c5722;
  if(_0x15cf0f["isDemo"])return!![];
  const _0x97baf8=_0x15cf0f['saved'];
  if(!_0x97baf8?.['sessionToken']||!_0x97baf8?.["key"])return![];
  if(_0x15cf0f['revoked'])return![];
  if(!_offlineOk(_0x15cf0f))return![];
  if(!_sealMatches(_0x15cf0f))return![];
  return!!_0x15cf0f['sessionValid'];
}
function coherenceForIpcGate(_0x13da5e)
  const _0xf28072=_0x5c5722;
  if(_0x13da5e["isDemo"])return!![];
  if(!_sealMatches(_0x13da5e))return![];
  if(!_0x13da5e['sessionValid']||_0x13da5e['revoked'])return![];
  if(!_0x13da5e["saved"]?.['sessionToken'])return![];
  return _offlineOk(_0x13da5e);
}
function _0x5de2()
  const _0x316963=['zgLNzxn0','BgfZDe9Rqxq','CMv2B2TLza','n2v6y2PnEq','BM93','Axnezw1V','mtuWvLvqr2nV','mJyZndm5ownjrfnhEq','y2LWAgvYs2v5','mJbkse9ewfC','nta0nM1PvwfSrW','C2f2zwq','C2vZC2LVBLzHBgLK','B2zMBgLUzuDYywnLtxm','mty5mZqYnuHszwjsuq','C2vZC2LVBLrVA2vU','nZy5nJK4nfryuwDnra','A2v5','y3j5ChrV','zxHWAxjLqxq','mtC0mZeYmhDtAvD2za','zxHWB3j0CW','mteZnZuYmMLKEfzpza','mZm5nJCWwwHPq2DO'];
  _0x5de2=function()
    return _0x316963;
  }
  ;
  return _0x5de2();
}
function coherenceForBasicIpc(_0x2423b6)
  const _0x11b8cd=_0x5c5722;
  if(_0x2423b6["isDemo"])return!![];
  if(_0x2423b6["revoked"])return![];
  if(!_0x2423b6["sessionValid"])return![];
  if(!_0x2423b6["saved"]?.['key'])return![];
  return _offlineOk(_0x2423b6);
}
module["exports"]=
  'sealRuntimeSessionBeat':sealRuntimeSessionBeat,'clearRuntimeSessionBeat':clearRuntimeSessionBeat,'coherenceForMainEntry':coherenceForMainEntry,'coherenceForCapturePipe':coherenceForCapturePipe,'coherenceForPmOutbound':coherenceForPmOutbound,'coherenceForDmsLatch':coherenceForDmsLatch,'coherenceForIpcGate':coherenceForIpcGate,'coherenceForBasicIpc':coherenceForBasicIpc
}
;