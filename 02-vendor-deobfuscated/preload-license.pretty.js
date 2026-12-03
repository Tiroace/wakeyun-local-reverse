function _0x44a4(_0x3ec135,_0x5906b6)
  _0x3ec135=_0x3ec135-0x1b7;
  const _0x2690c0=_0x2690();
  let _0x44a40a=_0x2690c0[_0x3ec135];
  if(_0x44a4['oQxVCL']===undefined)
    var _0x4cb478=function(_0x2b05de)
      const _0x47205b='abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/=';
      let _0x4ce7ca='',_0x323af1='';
      for(let _0x4fae75=0x0,_0x2121b4,_0x54e9cc,_0x57fb53=0x0;
      _0x54e9cc=_0x2b05de['charAt'](_0x57fb53++);
      ~_0x54e9cc&&(_0x2121b4=_0x4fae75%0x4?_0x2121b4*0x40+_0x54e9cc:_0x54e9cc,_0x4fae75++%0x4)?_0x4ce7ca+=String['fromCharCode'](0xff&_0x2121b4>>(-0x2*_0x4fae75&0x6)):0x0)
        _0x54e9cc=_0x47205b['indexOf'](_0x54e9cc);
      }
      for(let _0x27df20=0x0,_0x1b5014=_0x4ce7ca['length'];
      _0x27df20<_0x1b5014;
      _0x27df20++)
        _0x323af1+='%'+('00'+_0x4ce7ca['charCodeAt'](_0x27df20)['toString'](0x10))['slice'](-0x2);
      }
      return decodeURIComponent(_0x323af1);
    }
    ;
    _0x44a4['fmGHds']=_0x4cb478,_0x44a4['oWRYrQ']=
    }
    ,_0x44a4['oQxVCL']=!![];
  }
  const _0x3e630e=_0x2690c0[0x0],_0x37c73b=_0x3ec135+_0x3e630e,_0x5bfd36=_0x44a4['oWRYrQ'][_0x37c73b];
  return!_0x5bfd36?(_0x44a40a=_0x44a4['fmGHds'](_0x44a40a),_0x44a4['oWRYrQ'][_0x37c73b]=_0x44a40a):_0x44a40a=_0x5bfd36,_0x44a40a;
}
const _0x24151e=_0x44a4;
(function(_0x830054,_0x56bacc)
  const _0x5942e4=_0x44a4,_0x1e3858=_0x830054();
  while(!![])
    try
      const _0x323dfe=-parseInt(_0x5942e4(0x1c6))/0x1+parseInt(_0x5942e4(0x1c0))/0x2+-parseInt(_0x5942e4(0x1ba))/0x3+parseInt(_0x5942e4(0x1cb))/0x4+parseInt(_0x5942e4(0x1c7))/0x5*(parseInt(_0x5942e4(0x1bd))/0x6)+parseInt(_0x5942e4(0x1be))/0x7*(-parseInt(_0x5942e4(0x1cc))/0x8)+parseInt(_0x5942e4(0x1c8))/0x9*(parseInt(_0x5942e4(0x1c9))/0xa);
      if(_0x323dfe===_0x56bacc)break;
      else _0x1e3858['push'](_0x1e3858['shift']());
    }
    catch(_0x5d8403)
      _0x1e3858['push'](_0x1e3858['shift']());
    }
  }
}
(_0x2690,0x8ccdc));
const
  contextBridge,ipcRenderer
}
=require(_0x24151e(0x1cd));
function _0x2690()
  const _0x5abc6c=['mtC2mduXn3PKvgDUyq','BgLJzw5Zzs1ICM93C2vYlwrLDgvJDa','CMv2ywXPzgf0zs1ZyxzLza','mJC5mdz2uNLRu2W','mtrbtxLht2q','C2vUza','mZi2oda0qM12vMTf','BgLJzw5Zzufqsq','D2LUlwnSB3nL','z2v0lwXPy2vUC2uTzgv0ywLS','DMfSAwrHDguTBgLJzw5Zzq','B3bLBI11CMWTC21HCNq','odmZmZa1sg1ywxjQ','mZy1qMfJDhj6','mZzMqw9oyxi','ndu5otu1mhnrqMLODG','Aw52B2TL','mtm0mJi2ogjnC0nxrG','mJCYntC0nhzKwwLxva','zwXLy3rYB24','D2LUlw1HEgLTAxPL','D2LUlw1PBMLTAxPL','BgLJzw5Zzs1VAW'];
  _0x2690=function()
    return _0x5abc6c;
  }
  ;
  return _0x2690();
}
contextBridge['exposeInMainWorld'](_0x24151e(0x1c1),
  'winMinimize':()=>ipcRenderer['send'](_0x24151e(0x1b8)),'winMaximize':()=>ipcRenderer[_0x24151e(0x1bf)](_0x24151e(0x1b7)),'winClose':()=>ipcRenderer['send'](_0x24151e(0x1c2)),'getAppVersion':()=>ipcRenderer['invoke']('get-app-version'),'getDeviceInfo':()=>ipcRenderer['invoke']('license-device-info'),'checkAppUpdate':()=>ipcRenderer[_0x24151e(0x1ca)]('check-app-update'),'onAppNotices':_0x4ce7ca=>ipcRenderer['on']('app-notices',(_0x323af1,_0x4fae75)=>_0x4ce7ca(_0x4fae75)),'getLicenseDetail':()=>ipcRenderer[_0x24151e(0x1ca)](_0x24151e(0x1c3)),'revalidateSaved':()=>ipcRenderer['invoke'](_0x24151e(0x1bc)),'licenseOk':()=>ipcRenderer['send'](_0x24151e(0x1b9)),'getSavedRawKey':()=>ipcRenderer[_0x24151e(0x1ca)]('get-saved-raw-key'),'validateLicense':_0x2121b4=>ipcRenderer[_0x24151e(0x1ca)](_0x24151e(0x1c4),
    'key':_0x2121b4
  }
  ),'openExternal':_0x54e9cc=>ipcRenderer['invoke'](_0x24151e(0x1c5),_0x54e9cc),'copyText':_0x57fb53=>ipcRenderer[_0x24151e(0x1ca)]('copy-text',_0x57fb53),'detectBrowsers':()=>ipcRenderer[_0x24151e(0x1ca)](_0x24151e(0x1bb)),'setBrowserKind':_0x27df20=>ipcRenderer[_0x24151e(0x1ca)]('license-browser-set',
    'browserKind':_0x27df20
  }
  ),'onBrowserRequired':_0x1b5014=>ipcRenderer['on']('license-browser-required',()=>_0x1b5014())
}
);