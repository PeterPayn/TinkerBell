// The page's fixed elements.

export const $ = (id) => document.getElementById(id);
export const els = {
  list: $("list"), empty: $("empty"), form: $("form"), field: $("field"), save: $("save"),
  label: $("mode-label"), cancel: $("cancel-edit"), send: $("send"), clearSent: $("clear-sent"),
  toast: $("toast"), sheet: $("sheet"), qr: $("qr"), qrCount: $("qr-count"), qrInfo: $("qr-info"),
  done: $("done"), closeSheet: $("close-sheet"), syncStatus: $("sync-status"), hint: $("sync-hint"), hintText: $("sync-hint-text"), hintClose: $("sync-hint-close"),
  get: $("get"), suggest: $("suggest"),
  fMore: $("f-more"), scope: $("scope"), scopeWrap: $("scope-wrap"), fSheet: $("filter-sheet"),
  fSource: $("f-source"), fTag: $("f-tag"), fDue: $("f-due"), fImp: $("f-imp"), search: $("search"),
  actSheet: $("act-sheet"), actTitle: $("act-title"), actBody: $("act-body"), actClose: $("act-close"), fClear: $("f-clear"), fClose: $("f-close"),
  scan: $("scan"), scanVideo: $("scan-video"), scanCanvas: $("scan-canvas"), scanBar: $("scan-bar").firstElementChild,
  scanInfo: $("scan-info"), scanClose: $("scan-close"),
  ask: $("ask"), askHead: $("ask-head"), askText: $("ask-text"), askYes: $("ask-yes"), askNo: $("ask-no"),
  menuBtn: $("menu-btn"), drawer: $("drawer"), drawerBody: $("drawer-body"),
  help: $("help"), helpClose: $("help-close"), about: $("about"), aboutClose: $("about-close"), aboutVersion: $("about-version"),
  focus: $("focus"), fcBack: $("fc-back"), fcSource: $("fc-source"), fcText: $("fc-text"), fcMeta: $("fc-meta"), fcKeep: $("fc-keep"),
  fcStatus: $("fc-status"), fcEdit: $("fc-edit"), fcImp: $("fc-imp"), fcMore: $("fc-more"), fcDelete: $("fc-delete"), fcNext: $("fc-next"),
  fcRestore: $("fc-restore"), fcAtts: $("fc-atts"), fcAttAdd: $("fc-att-add"), fcAttPhoto: $("fc-att-photo"), fcAttFile: $("fc-att-file"), fcAttCam: $("fc-att-cam"), fcAttNote: $("fc-att-note"), stStyle: $("st-style"), stStyleNote: $("st-style-note"), stListsWrap: $("st-lists-wrap"), stLists: $("st-lists"), stFolderForm: $("st-folderform"), stFolder: $("st-folder"),
  settings: $("settings"), stBack: $("st-back"), stTheme: $("st-theme"), stAbout: $("st-about"), aboutCoffee: $("about-coffee"), stCelebrate: $("st-celebrate"), stVibrate: $("st-vibrate"),
  stBatch: $("st-batch"), batch: $("batch"), bBack: $("b-back"), bWish: $("b-wish"), bCopy: $("b-copy"), bPaste: $("b-paste"),
  bTags: $("b-tags"), bPeople: $("b-people"), bSmart: $("b-smart"), bDue: $("b-due"), bInfo: $("b-info"), bAdd: $("b-add"),
  bProblemsBtn: $("b-problems-btn"), bProblems: $("b-problems"), bProblemsList: $("b-problems-list"), bFix: $("b-fix"), bUndo: $("b-undo"), bClear: $("b-clear"),
  stStart: $("st-start"), stDroppedInfo: $("st-dropped-info"), stClearDropped: $("st-clear-dropped"), stBackup: $("st-backup"), stRemind: $("st-remind"), stWorkdays: $("st-workdays"), stDueAt: $("st-dueat"), stBriefAt: $("st-briefat"), stRemindNote: $("st-remind-note"), stRestore: $("st-restore"), stRestoreFile: $("st-restore-file"), stSyncCode: $("st-synccode"), stSyncFile: $("st-syncfile"), stSyncNew: $("st-syncnew"), stSyncPick: $("st-syncfile-pick"),
  fcRow1: $("fc-row1"), fcRow2: $("fc-row2"), fcTags: $("fc-tags"), fcTagForm: $("fc-tagform"), fcTag: $("fc-tag"), fcNote: $("fc-note"),
};
