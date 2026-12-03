'use strict';
const _0x55e45d=_0x1407;
(function(_0x389b4b,_0x5c305b)
  const _0x7467fc=_0x1407,_0x3c91eb=_0x389b4b();
  while(!![])
    try
      const _0x2e7f98=-parseInt("479550MGOLLw")/0x1+-parseInt("404762QAmyeu")/0x2*(-parseInt("6bzmgyY")/0x3)+-parseInt("4353072eGmGQz")/0x4+-parseInt("629305TQEIVV")/0x5*(-parseInt("24oajRuw")/0x6)+parseInt("106302dJPIqr")/0x7*(parseInt("560VCbuLK")/0x8)+parseInt("10043712GTsnxc")/0x9+-parseInt("180JilRwn")/0xa*(parseInt("469051nphfaZ")/0xb);
      if(_0x2e7f98===_0x5c305b)break;
      else _0x3c91eb['push'](_0x3c91eb['shift']());
    }
    catch(_0x48490d)
      _0x3c91eb['push'](_0x3c91eb['shift']());
    }
  }
}
(_0x1a34,0xb78de));
function _0x1407(_0x474a91,_0x4c87c6)
  _0x474a91=_0x474a91-0x177;
  const _0x1a3488=_0x1a34();
  let _0x1407b2=_0x1a3488[_0x474a91];
  if(_0x1407['LhPhRW']===undefined)
    var _0x448e58=function(_0x4362f5)
      const _0x40b25f='abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/=';
      let _0x43f924='',_0x4237c0='';
      for(let _0x250f4c=0x0,_0x199a3b,_0x5f0777,_0x1617a5=0x0;
      _0x5f0777=_0x4362f5['charAt'](_0x1617a5++);
      ~_0x5f0777&&(_0x199a3b=_0x250f4c%0x4?_0x199a3b*0x40+_0x5f0777:_0x5f0777,_0x250f4c++%0x4)?_0x43f924+=String['fromCharCode'](0xff&_0x199a3b>>(-0x2*_0x250f4c&0x6)):0x0)
        _0x5f0777=_0x40b25f['indexOf'](_0x5f0777);
      }
      for(let _0x4512ea=0x0,_0x207b98=_0x43f924['length'];
      _0x4512ea<_0x207b98;
      _0x4512ea++)
        _0x4237c0+='%'+('00'+_0x43f924['charCodeAt'](_0x4512ea)['toString'](0x10))['slice'](-0x2);
      }
      return decodeURIComponent(_0x4237c0);
    }
    ;
    _0x1407['nAgkAr']=_0x448e58,_0x1407['zZKxxl']=
    }
    ,_0x1407['LhPhRW']=!![];
  }
  const _0x17449d=_0x1a3488[0x0],_0xa86712=_0x474a91+_0x17449d,_0x12f38f=_0x1407['zZKxxl'][_0xa86712];
  return!_0x12f38f?(_0x1407b2=_0x1407['nAgkAr'](_0x1407b2),_0x1407['zZKxxl'][_0xa86712]=_0x1407b2):_0x1407b2=_0x12f38f,_0x1407b2;
}
function normalizePem(_0x43f924)
  const _0x426948=_0x1407;
  let _0x4237c0=typeof _0x43f924==='string'?_0x43f924:Buffer['from'](_0x43f924||'')["toString"]("utf8");
  _0x4237c0=String(_0x4237c0||'')["trim"]();
  if(!_0x4237c0)return'';
  return _0x4237c0=_0x4237c0['replace'](/\\r\\n/g,'\x0a')["replace"](/\\n/g,'\x0a')["replace"](/\r\n/g,'\x0a'),_0x4237c0;
}
function _0x1a34()
  const _0x3a4013=['mta2mZaYzePqsxfY','mtGWsMLSuNDU','mJrVywPsDxC','nda0nZyYuufTEwv1','DgvZDa','CMvWBgfJzq','nJi5mZa1vfffsvzw','DxrMoa','mtaWndm3mtjhvhnUEgm','ChjPugvT','zxHWB3j0CW','CMvHzhK','x2XVywrfCNjVCG','nMj6BwD5wq','C2LNBKzPzwXKCW','ndC5ntuWtuDpteX3','ndy5mduXBNbOzMfA','ndm1mZa3mMvhBuDrEG','ntyWvKnIDuXl','Dg9tDhjPBMC','DhjPBq','C2LNBKnVBNzgAwvSzhm'];
  _0x1a34=function()
    return _0x3a4013;
  }
  ;
  return _0x1a34();
}
class TicketGuardSigner
  constructor(_0x250f4c)
    const _0x29d77c=_0x1407;
    this['priPem']=normalizePem(_0x250f4c),this['_loadError']='',!(this["priPem"]&&/BEGIN[\w\s]*PRIVATE KEY/["test"](this["priPem"]))&&(this["_loadError"]='invalid-pem');
  }
  get['ready']()
    return!this['_loadError']&&!!this['priPem'];
  }
  get['loadError']()
    const _0x197d49=_0x1407;
    return this["_loadError"];
  }
  ["signFields"](_0x199a3b)
    const _0x53d8a8=_0x55e45d;
    if(!this["ready"])return Promise['resolve']('');
    return require('./protocol-client')["signConvFields"](this['priPem'],_0x199a3b||
    }
    );
  }
}
function signConvFields(_0x5f0777,_0x1617a5)
  const _0x380d74=_0x55e45d;
  return new TicketGuardSigner(_0x5f0777)["signFields"](_0x1617a5||
  }
  );
}
module["exports"]=
  'TicketGuardSigner':TicketGuardSigner,'signConvFields':signConvFields,'normalizePem':normalizePem
}
;