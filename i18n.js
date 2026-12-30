// bokuseki 多言語辞書
// 対応言語: ja / en / zh-Hant / zh-Hans
  const I18N = {
    ja: {
      docTitle: 'bokuseki',
      undo: '戻す (Ctrl+Z)', redo: '進む (Ctrl+Y)', clear: '現在のレイヤーを消去',
      penOnly: 'ペン専用', paperBtn: '用紙・サイズ・補助線',
      orient: '用紙の縦横切替', brush3d: '筆先ガイド表示',
      layers: 'レイヤー', settings: '設定', exportBtn: '書き出し',
      brush: '毛筆 (B) / Shift: 直線', waterBrush: '水筆 (W)',
      eraser: '吸い取り紙 (E)', seal: '落款 (S)',
      color: '墨色・顔彩', inkstone: '墨つぎ (R)',
      brushSize: '筆の太さ', inkShade: '墨・水量',
      waterJar: 'にじみ・水量', hairTip: '筆・毛質・穂長 (1-4)',
      rack_chufude: '条幅', rack_kofude: '小楷', rack_kana: '仮名', rack_tenrei: '篆隷',
      rackTip_chufude: '条幅 (1) — 兼毫・中鋒・200px',
      rackTip_kofude: '小楷 (2) — 狼毫・短鋒・10px',
      rackTip_kana: '仮名 (3) — 狼毫・長鋒・22px',
      rackTip_tenrei: '篆隷 (4) — 羊毫・短鋒・84px',
      hair_langhao: '狼毫・硬', hair_jianhao: '兼毫・中', hair_yanghao: '羊毫・柔',
      hairLbl_langhao: '狼毫', hairLbl_jianhao: '兼毫', hairLbl_yanghao: '羊毫',
      tip_short: '短鋒', tip_medium: '中鋒', tip_long: '長鋒',
      tipLbl_short: '短鋒', tipLbl_medium: '中鋒', tipLbl_long: '長鋒',
      lblHairStiff: '穂先の硬さ', lblTipLen: '穂先の長さ', lblSplitEase: '毛先の割れやすさ',
      fineSummary: '筆の微調整', rackAddTip: '今の設定で筆枠を追加（最大8枠）', rackResetTip: '既定4枠に戻す', rackShareTip: 'この筆設定だけの共有リンクをコピー',
      metallicToggleText: '箔', metallicTip: '箔',
      lblSheenText: '光沢', lblCustomColorEdit: 'パレット色を編集', ttlPlatesSection: 'レイヤー',
      newPlateTitle: '新しいレイヤー', newPlateTip: 'パレットの色を選んで新しいレイヤーに描きます',
      railAddColorTip: '{name}（新しいレイヤーを追加）',
      newPlateNextColor: '{name}で描く', newPlateChooseColor: '色を選んで追加',
      newPlateModePill: '新しいレイヤーに描画', editingPlateModePill: '「{name}」に描画・変更',
      newLayerBadge: '追加',
      backToNewPlate: '追加へ', customPlateColorEdit: 'このレイヤーを自由色に変更',
      plateInspectorHint: 'レイヤーを選ぶと色・不透明度・合成を変更できます',
      splitTip: '筆割れ', sheenTip: '光沢（0%: 松煙 / 100%: 油煙）',
      infInkTip: '墨切れなし', resetPalTip: 'パレットを初期色に戻す',
      tabLayers: 'レイヤー', tabSettings: '設定',
      btnAddLayer: '+ 追加', btnMergeLayer: '結合', btnDelLayer: '削除',
      lblLayerOp: '不透明度', lblLayerBlend: '合成',
      optBlendNormal: '通常', optBlendMultiply: '乗算', optBlendDarken: '比較(暗)', optBlendBurn: '焼き込み', optBlendScreen: 'スクリーン', optBlendOverlay: 'オーバーレイ',
      lblDiagType: '種別 / 筆圧', lblDiagTilt: '傾き / 補正',
      ttlBrushFine: '入力・補正', ttlTiltCal: 'ペン垂直補正', ttlPaperUnderlay: '用紙・下絵',
      lblLanguage: '言語', lblPresetJson: '環境設定JSON',
      btnExportPreset: 'JSON保存', btnImportPreset: 'JSON読込', btnCopyShareUrl: '共有URLをコピー', hwPressure: '筆圧', hwPseudo: '擬似筆圧', hwTilt: '傾き', hwCalBtn: '補正', hwCalBtnDone: '補正済', pseudoCurveNote: '擬似筆圧中', curveHint: 'タップで点追加・ドラッグ調整・ダブルタップで削除', calModalTitle: 'ペン補正', calTabPressure: '筆圧', calTabTilt: '傾き', btnCalRetry: 'やり直し', btnCalClear: '解除', btnCalApply: '適用', calTiltPrompt: 'ペンを垂直に立てて記録', calStepLight: '1/3 軽く引く', calStepMid: '2/3 普通に引く', calStepHeavy: '3/3 強く引く', calStepDone: '試し書きして確認', toastShareCopied: '共有URLをコピーしました', toastShareLoaded: '共有URLの設定を読み込みました',
      btnCalTilt: '現在位置を垂直に (C)', btnResetTilt: 'リセット',
      btnResetPaperBg: 'リセット', btnApplySheetSize: '適用',
      btnLoadPaperTex: '読込', btnClearPaperTex: '解除',
      btnLoadGuideImg: '読込', btnClearGuideImg: '解除',
      btnLoadSealImg: '読込', btnClearSealImg: '解除',
      btnExportPNG: 'PNG', btnExportSVG: 'SVG', btnExportSplitSVG: '分版SVG',
      lblPaperSize: 'サイズ', lblGuideMode: '補助線',
      lblColsRows: '列×行', lblMargin: '余白', lblOpacity: '濃さ', lblGuideColor: '罫色',
      lblSealImg: '画像', lblSealText: '文字', lblSealShape: '形',
      lblSealStyle: '彫り', lblSealChip: '欠け', lblSealSize: '大きさ',
      optSizeDefault: '標準 (1600×1131)', optSizeHanshi: '半紙 (1350×1800)',
      optSizeHansetsu: '半切 (700×2400)', optSizeTanzaku: '短冊 (420×2040)',
      optSizeShikishi: '色紙 (1440×1620)', optSizeSquare: '正方形 (1500×1500)',
      optSizeCustom: 'カスタム',
      optGuideNone: 'なし', optGuideKeishiV: '縦罫',
      optGuideKeishiH: '横罫', optGuideMizige: '米字格', optGuideJiugong: '九宮格',
      optGcAuto: '自動', optGcShu: '朱', optGcAi: '藍',
      optGcCha: '茶', optGcSumi: '墨',
      optSealSquare: '角印', optSealCircle: '丸印',
      optSealHakubun: '白抜き', optSealShubun: '線彫り',
      btnCurveReset: 'リセット', btnCustomBrushApply: 'マイ筆', btnCustomBrushSave: '＋保存', btnNewDoc: '新規キャンバス', lblPaperBleed: '滲み', bleed_0: '無', bleed_low: '弱', bleed_std: '標', bleed_high: '強',
      lblInkCap: '墨の持ち', lblDryStr: '掠れ強さ', lblSplatter: '飛沫・粒子拡散',
      lblSmooth: '手ぶれ補正', lblTiltSens: '傾き感度', lblTwistSens: 'ねじり感度', lblCurve: '筆圧曲線',
      lblBgColor: '背景色', lblPaperImg: '紙画像', lblGuideImg: '罫紙・お手本',
      lblUnderlayOp: '下絵濃さ',
      toastTiltCalibrated: '垂直を補正しました（X {x}° / Y {y}°）',
      toastCanvasResized: '用紙サイズ変更 ({w}×{h})',
      toastSwitchedBrush: '{label}に切り替えました',
      toastSvgSaved: 'SVGを保存しました（{count}画）',
      toastSplitSvgSaved: '分版SVGを保存しました（{count}版）',
      toastCustomBrushSaved: 'マイ筆を保存しました',
      toastCustomBrushLoaded: 'マイ筆を呼び出しました',
      btnNewDocConfirm: 'もう一度押して確定',
      toastNewDocDone: '白紙から新しく始めました',
      inkInfiniteVal: '常潤 ∞',
      inkRemainVal: '墨残量 {pct}%',
      inkEmptyTip: '墨切れ — クリックまたは R で墨つぎ',
      layerVisibleTip: '表示中',
      layerHiddenTip: '非表示',
      layerRenameTip: 'ダブルクリックで名前変更',
      layerDotTip: '{name}',
      hwPressureTip: '実筆圧モード',
      hwPseudoTip: '擬似筆圧モード',
      hwTiltTip: '傾きセンサー対応',
      hwTwist: 'ねじり',
      hwTwistTip: 'ねじりセンサー対応',
      swatchTip: '{name}',
      paperTabTex: '紙質',
      paperTabPage: 'ページ・補助線',
      newDocTip: '新規キャンバス',
      projectsBtn: 'プロジェクト',
      projectsModalTitle: 'プロジェクト',
      projectTitlePlaceholder: '作品名',
      btnProjectSaveOverwrite: '上書き保存',
      btnProjectSaveNew: '新規保存',
      btnProjectExportFile: 'ファイル保存',
      btnProjectImportFile: 'ファイル読込',
      projectUnsavedHint: '未保存のキャンバス',
      projectEditingHint: '編集中: {title}',
      projectUntitled: '無題',
      projectBadgeActive: '編集中',
      projectOpen: '開く',
      projectPreview: '拡大',
      projectPreviewTip: '簡易プレビュー',
      projectDuplicate: '複製',
      projectDelete: '削除',
      projectDeleteConfirmShort: '確認',
      projectExportOne: 'ファイル保存',
      projectRenameTip: 'ダブルクリックで名前変更',
      projectCopySuffix: '(コピー)',
      projectsEmpty: '保存済みのプロジェクトはまだありません。',
      toastProjectSaved: '「{title}」を保存しました',
      toastProjectOverwritten: '「{title}」を上書き保存しました',
      toastProjectOpened: '「{title}」を開きました',
      toastProjectRenamed: '作品名を変更しました',
      toastProjectDuplicated: 'プロジェクトを複製しました',
      toastProjectDeleted: 'プロジェクトを削除しました',
      toastProjectDeleteConfirm: 'もう一度押すと削除します',
      toastProjectExported: 'プロジェクトファイルを保存しました',
      toastProjectImported: '「{title}」を読み込みました',
      toastProjectSaveFailed: '保存に失敗しました',
      toastProjectLoadFailed: 'プロジェクトを読み込めませんでした',
      toastProjectImportInvalid: '対応していないプロジェクトファイルです',
      wipeInkTip: '穂先の墨を落とす',
      helpBtnTip: 'ヘルプ・バージョン',
      envSlotsTitle: '設定スロット',
      btnAddEnvSlot: '＋ 追加',
      presetJsonHead: '環境設定JSON',
      layerColorPopTitle: 'このレイヤーの色',
      layerColorCustom: '自由色',
      layerColorChangeTip: 'このレイヤーの色を変更',
      sealColorChangeTip: '落款の色を変更',
      sealGlyph: '印',
      brushRackHint: 'ダブルクリックで名前変更',
      updateToastMsg: '新しい版があります',
      btnUpdateReload: '再読み込み'
    },
    en: {
      docTitle: 'bokuseki',
      undo: 'Undo (Ctrl+Z)', redo: 'Redo (Ctrl+Y)', clear: 'Clear Layer',
      penOnly: 'Pen Only (Ignore Touch)', paperBtn: 'Paper / Size / Guides',
      orient: 'Rotate Orientation', brush3d: '3D Brush Guide',
      layers: 'Layers', settings: 'Settings', exportBtn: 'Export (PNG / SVG)',
      brush: 'Brush (B) / Shift: Line', waterBrush: 'Water Brush (W)',
      eraser: 'Blotter (E)', seal: 'Stamp (S)',
      color: 'Ink Color (Right-click to edit)', inkstone: 'Refill Ink (R)',
      brushSize: 'Brush Size (6–240, scroll wheel)', inkShade: 'Ink & Water (Wheel: Ink / Shift: Water)',
      waterJar: 'Water / Bleed', hairTip: 'Brush Presets / Hair / Tip (1-4)',
      rack_chufude: 'Standard', rack_kofude: 'Fine', rack_kana: 'Slender', rack_tenrei: 'Broad',
      rackTip_chufude: 'Standard (1) — Balanced / Medium / 200px',
      rackTip_kofude: 'Fine (2) — Firm / Short / 10px',
      rackTip_kana: 'Slender (3) — Firm / Long / 22px',
      rackTip_tenrei: 'Broad (4) — Soft / Short / 84px',
      hair_langhao: 'Firm', hair_jianhao: 'Balanced', hair_yanghao: 'Soft',
      hairLbl_langhao: 'Firm', hairLbl_jianhao: 'Balanced', hairLbl_yanghao: 'Soft',
      tip_short: 'Short Tip', tip_medium: 'Medium Tip', tip_long: 'Long Tip',
      tipLbl_short: 'Short', tipLbl_medium: 'Medium', tipLbl_long: 'Long',
      lblHairStiff: 'Tip Stiffness', lblTipLen: 'Tip Length', lblSplitEase: 'Bristle Split',
      fineSummary: 'Brush fine-tuning', rackAddTip: 'Add a brush slot from current settings (max 8)', rackResetTip: 'Reset to the 4 default slots', rackShareTip: 'Copy a share link for this brush only',
      metallicToggleText: 'Foil', metallicTip: 'Foil (Metallic sheen)',
      lblSheenText: 'Gloss', lblCustomColorEdit: 'Edit palette color', ttlPlatesSection: 'Layers',
      newPlateTitle: 'New layer', newPlateTip: 'Pick a palette color to draw on a new layer',
      railAddColorTip: '{name} (add new layer)',
      newPlateNextColor: 'Draw in {name}', newPlateChooseColor: 'Pick a color',
      newPlateModePill: 'Draw on new layer', editingPlateModePill: 'Draw & edit "{name}"',
      newLayerBadge: 'Add',
      backToNewPlate: 'Add', customPlateColorEdit: 'Custom layer color',
      plateInspectorHint: 'Select a layer below to edit color, opacity, or blend',
      splitTip: 'Bristle Split', sheenTip: 'Gloss (0%: matte / 100%: glossy)',
      infInkTip: 'No dry-out', resetPalTip: 'Reset palette',
      tabLayers: 'Layers', tabSettings: 'Settings',
      btnAddLayer: '+ Add', btnMergeLayer: 'Merge', btnDelLayer: 'Delete',
      lblLayerOp: 'Opacity', lblLayerBlend: 'Blend',
      optBlendNormal: 'Normal', optBlendMultiply: 'Multiply', optBlendDarken: 'Darken', optBlendBurn: 'Color Burn', optBlendScreen: 'Screen', optBlendOverlay: 'Overlay',
      lblDiagType: 'Input / Press.', lblDiagTilt: 'Tilt / Cal.',
      ttlBrushFine: 'Input & Smoothing (Global)', ttlTiltCal: 'Tilt Calibration', ttlPaperUnderlay: 'Paper & Underlay',
      lblLanguage: 'Language', lblPresetJson: 'Preset (JSON)',
      btnExportPreset: 'Save JSON', btnImportPreset: 'Load JSON', btnCopyShareUrl: 'Copy Share URL', hwPressure: 'Pressure', hwPseudo: 'Simulated', hwTilt: 'Tilt', hwCalBtn: 'Calibrate', hwCalBtnDone: 'Calibrated', pseudoCurveNote: 'Simulated', curveHint: 'Tap to add · Drag to move · Double-tap to delete', calModalTitle: 'Pen Calibration', calTabPressure: 'Pressure', calTabTilt: 'Tilt', btnCalRetry: 'Retry', btnCalClear: 'Clear', btnCalApply: 'Apply', calTiltPrompt: 'Hold pen upright and record', calStepLight: '1/3 Draw lightly', calStepMid: '2/3 Draw normally', calStepHeavy: '3/3 Draw firmly', calStepDone: 'Test stroke & confirm', toastShareCopied: 'Share URL copied', toastShareLoaded: 'Loaded settings from URL',
      btnCalTilt: 'Set Upright (C)', btnResetTilt: 'Reset',
      btnResetPaperBg: 'Reset', btnApplySheetSize: 'Apply',
      btnLoadPaperTex: 'Load', btnClearPaperTex: 'Clear',
      btnLoadGuideImg: 'Load', btnClearGuideImg: 'Clear',
      btnLoadSealImg: 'Load', btnClearSealImg: 'Clear',
      btnExportPNG: 'PNG', btnExportSVG: 'SVG', btnExportSplitSVG: 'Split SVG',
      lblPaperSize: 'Size', lblGuideMode: 'Guides',
      lblColsRows: 'Col×Row', lblMargin: 'Margin', lblOpacity: 'Opacity', lblGuideColor: 'Color',
      lblSealImg: 'Image', lblSealText: 'Text', lblSealShape: 'Shape',
      lblSealStyle: 'Style', lblSealChip: 'Wear', lblSealSize: 'Size',
      optSizeDefault: 'Standard (1600×1131)', optSizeHanshi: 'Portrait (1350×1800)',
      optSizeHansetsu: 'Tall (700×2400)', optSizeTanzaku: 'Narrow (420×2040)',
      optSizeShikishi: 'Card (1440×1620)', optSizeSquare: 'Square (1500×1500)',
      optSizeCustom: 'Custom',
      optGuideNone: 'None', optGuideKeishiV: 'Vertical Lines',
      optGuideKeishiH: 'Horizontal Lines', optGuideMizige: 'Star Grid', optGuideJiugong: '3×3 Grid',
      optGcAuto: 'Auto', optGcShu: 'Red', optGcAi: 'Blue',
      optGcCha: 'Brown', optGcSumi: 'Gray',
      optSealSquare: 'Square', optSealCircle: 'Circle',
      optSealHakubun: 'White Text', optSealShubun: 'Red Text',
      btnCurveReset: 'Reset', btnCustomBrushApply: 'My Brush', btnCustomBrushSave: '+ Save', btnNewDoc: 'New Canvas', lblPaperBleed: 'Bleed', bleed_0: 'Off', bleed_low: 'Low', bleed_std: 'Std', bleed_high: 'High',
      lblInkCap: 'Ink Capacity', lblDryStr: 'Dryness', lblSplatter: 'Splatter',
      lblSmooth: 'Smoothing', lblTiltSens: 'Tilt Sens.', lblTwistSens: 'Twist Sens.', lblCurve: 'Pressure Curve',
      lblBgColor: 'Bg Color', lblPaperImg: 'Paper Img', lblGuideImg: 'Guide Img',
      lblUnderlayOp: 'Img Opacity',
      toastTiltCalibrated: 'Tilt calibrated (X {x}° / Y {y}°)',
      toastCanvasResized: 'Canvas resized ({w}×{h})',
      toastSwitchedBrush: 'Switched to {label}',
      toastSvgSaved: 'SVG saved ({count} strokes)',
      toastSplitSvgSaved: 'Layer SVGs saved ({count} layers)',
      toastCustomBrushSaved: 'Custom brush saved',
      toastCustomBrushLoaded: 'Custom brush loaded',
      btnNewDocConfirm: 'Click again to reset',
      toastNewDocDone: 'Started a new blank canvas',
      inkInfiniteVal: 'Inf ∞',
      inkRemainVal: 'Ink {pct}%',
      inkEmptyTip: 'Out of ink — Click or press R to refill',
      layerVisibleTip: 'Visible (click to hide)',
      layerHiddenTip: 'Hidden (click to show)',
      layerRenameTip: 'Double-click to rename',
      layerDotTip: '{name} (Click: select / Right-click: visibility / Drag: reorder)',
      hwPressureTip: 'Hardware pressure mode',
      hwPseudoTip: 'Speed-based simulated pressure mode',
      hwTiltTip: 'Tilt sensor active',
      hwTwist: 'Twist',
      hwTwistTip: 'Barrel rotation (twist) sensor active',
      swatchTip: '{name} (Right-click to edit color)',
      paperTabTex: 'Paper',
      paperTabPage: 'Page & Guides',
      newDocTip: 'Clear canvas & start new (click twice)',
      projectsBtn: 'Projects',
      projectsModalTitle: 'Projects',
      projectTitlePlaceholder: 'Title',
      btnProjectSaveOverwrite: 'Overwrite',
      btnProjectSaveNew: 'Save New',
      btnProjectExportFile: 'Export',
      btnProjectImportFile: 'Import',
      projectUnsavedHint: 'Unsaved canvas',
      projectEditingHint: 'Editing: {title}',
      projectUntitled: 'Untitled',
      projectBadgeActive: 'Active',
      projectOpen: 'Open',
      projectPreview: 'Preview',
      projectPreviewTip: 'Preview',
      projectDuplicate: 'Copy',
      projectDelete: 'Delete',
      projectDeleteConfirmShort: 'Confirm',
      projectExportOne: 'Export',
      projectRenameTip: 'Double-click to rename',
      projectCopySuffix: '(Copy)',
      projectsEmpty: 'No projects yet.',
      toastProjectSaved: 'Saved "{title}"',
      toastProjectOverwritten: 'Updated "{title}"',
      toastProjectOpened: 'Opened "{title}"',
      toastProjectRenamed: 'Project renamed',
      toastProjectDuplicated: 'Project duplicated',
      toastProjectDeleted: 'Project deleted',
      toastProjectDeleteConfirm: 'Click again to delete',
      toastProjectExported: 'Exported',
      toastProjectImported: 'Imported "{title}"',
      toastProjectSaveFailed: 'Save failed',
      toastProjectLoadFailed: 'Load failed',
      toastProjectImportInvalid: 'Invalid project file',
      wipeInkTip: 'Wipe ink',
      helpBtnTip: 'Help',
      envSlotsTitle: 'Slots',
      btnAddEnvSlot: '+ Add',
      presetJsonHead: 'JSON',
      layerColorPopTitle: 'Layer Color',
      layerColorCustom: 'Custom',
      layerColorChangeTip: 'Change this layer color',
      sealColorChangeTip: 'Change stamp color',
      sealGlyph: '印',
      brushRackHint: 'Double-click to rename',
      updateToastMsg: 'Update available',
      btnUpdateReload: 'Reload'
    },
    'zh-Hant': {
      docTitle: 'bokuseki',
      undo: '還原 (Ctrl+Z)', redo: '重做 (Ctrl+Y)', clear: '清除圖層',
      penOnly: '僅限觸控筆', paperBtn: '紙張・尺寸・格線',
      orient: '橫豎切換', brush3d: '筆鋒引導',
      layers: '圖層', settings: '設定', exportBtn: '匯出',
      brush: '毛筆 (B) / Shift: 直線', waterBrush: '水筆 (W)',
      eraser: '吸水紙 (E)', seal: '落款 (S)',
      color: '墨色・顏彩', inkstone: '蘸墨 (R)',
      brushSize: '筆觸粗細', inkShade: '墨色・水量',
      waterJar: '水量・暈染', hairTip: '毛筆・毛質・鋒長 (1-4)',
      rack_chufude: '條幅', rack_kofude: '小楷', rack_kana: '假名', rack_tenrei: '篆隸',
      rackTip_chufude: '條幅 (1) — 兼毫・中鋒・200px',
      rackTip_kofude: '小楷 (2) — 狼毫・短鋒・10px',
      rackTip_kana: '假名 (3) — 狼毫・長鋒・22px',
      rackTip_tenrei: '篆隸 (4) — 羊毫・短鋒・84px',
      hair_langhao: '狼毫・硬', hair_jianhao: '兼毫・中', hair_yanghao: '羊毫・柔',
      hairLbl_langhao: '狼毫', hairLbl_jianhao: '兼毫', hairLbl_yanghao: '羊毫',
      tip_short: '短鋒', tip_medium: '中鋒', tip_long: '長鋒',
      tipLbl_short: '短鋒', tipLbl_medium: '中鋒', tipLbl_long: '長鋒',
      lblHairStiff: '筆鋒硬度', lblTipLen: '筆鋒長度', lblSplitEase: '分叉程度',
      fineSummary: '筆的微調', rackAddTip: '以目前設定新增筆槽（最多8個）', rackResetTip: '還原為預設4個筆槽', rackShareTip: '複製此筆設定的分享連結',
      metallicToggleText: '箔', metallicTip: '箔',
      lblSheenText: '光澤', lblCustomColorEdit: '編輯調色盤顏色', ttlPlatesSection: '圖層',
      newPlateTitle: '新增圖層', newPlateTip: '選擇調色盤顏色以繪製新圖層',
      railAddColorTip: '{name}（新增圖層）',
      newPlateNextColor: '以{name}繪製', newPlateChooseColor: '選擇顏色新增',
      newPlateModePill: '繪製至新圖層', editingPlateModePill: '繪製・變更「{name}」',
      newLayerBadge: '新增',
      backToNewPlate: '新增', customPlateColorEdit: '自訂此圖層顏色',
      plateInspectorHint: '點選下方圖層可變更顏色、不透明度與混合模式',
      splitTip: '分叉', sheenTip: '光澤（0%: 松煙 / 100%: 油煙）',
      infInkTip: '不枯墨', resetPalTip: '重設調色盤',
      tabLayers: '圖層', tabSettings: '設定',
      btnAddLayer: '+ 新增', btnMergeLayer: '合併', btnDelLayer: '刪除',
      lblLayerOp: '不透明度', lblLayerBlend: '混合',
      optBlendNormal: '正常', optBlendMultiply: '色彩增值', optBlendDarken: '變暗', optBlendBurn: '加深顏色', optBlendScreen: '濾色', optBlendOverlay: '覆蓋',
      lblDiagType: '輸入 / 筆壓', lblDiagTilt: '傾斜 / 校準',
      ttlBrushFine: '輸入與修正', ttlTiltCal: '筆身垂直校準', ttlPaperUnderlay: '紙張與底圖',
      lblLanguage: '語言', lblPresetJson: '環境設定 JSON',
      btnExportPreset: '儲存 JSON', btnImportPreset: '匯入 JSON', btnCopyShareUrl: '複製分享連結', hwPressure: '壓感', hwPseudo: '模擬壓感', hwTilt: '傾斜', hwCalBtn: '校準', hwCalBtnDone: '已校準', pseudoCurveNote: '模擬壓感中', curveHint: '點擊新增 · 拖曳調整 · 雙擊刪除', calModalTitle: '筆壓校準', calTabPressure: '壓感', calTabTilt: '傾斜', btnCalRetry: '重來', btnCalClear: '清除', btnCalApply: '套用', calTiltPrompt: '將觸控筆直立並記錄', calStepLight: '1/3 輕畫一筆', calStepMid: '2/3 正常畫一筆', calStepHeavy: '3/3 重壓一筆', calStepDone: '試寫確認', toastShareCopied: '已複製分享連結', toastShareLoaded: '已載入連結設定',
      btnCalTilt: '設為垂直 (C)', btnResetTilt: '重設',
      btnResetPaperBg: '重設', btnApplySheetSize: '套用',
      btnLoadPaperTex: '載入', btnClearPaperTex: '清除',
      btnLoadGuideImg: '載入', btnClearGuideImg: '清除',
      btnLoadSealImg: '載入', btnClearSealImg: '清除',
      btnExportPNG: 'PNG', btnExportSVG: 'SVG', btnExportSplitSVG: '分版 SVG',
      lblPaperSize: '尺寸', lblGuideMode: '格線',
      lblColsRows: '列×行', lblMargin: '留白', lblOpacity: '濃淡', lblGuideColor: '線色',
      lblSealImg: '印章圖', lblSealText: '印文', lblSealShape: '形狀',
      lblSealStyle: '刻法', lblSealChip: '擊邊', lblSealSize: '大小',
      optSizeDefault: '標準 (1600×1131)', optSizeHanshi: '半紙 (1350×1800)',
      optSizeHansetsu: '條幅 (700×2400)', optSizeTanzaku: '詩箋 (420×2040)',
      optSizeShikishi: '卡紙 (1440×1620)', optSizeSquare: '正方形 (1500×1500)',
      optSizeCustom: '自訂',
      optGuideNone: '無', optGuideKeishiV: '豎行格',
      optGuideKeishiH: '橫行格', optGuideMizige: '米字格', optGuideJiugong: '九宮格',
      optGcAuto: '自動', optGcShu: '朱紅', optGcAi: '靛藍',
      optGcCha: '茶褐', optGcSumi: '墨灰',
      optSealSquare: '方印', optSealCircle: '圓印',
      optSealHakubun: '白文', optSealShubun: '朱文',
      btnCurveReset: '重設', btnCustomBrushApply: '自訂筆', btnCustomBrushSave: '＋儲存', btnNewDoc: '開新畫布', lblPaperBleed: '暈染', bleed_0: '無', bleed_low: '弱', bleed_std: '中', bleed_high: '強',
      lblInkCap: '含墨量', lblDryStr: '飛白強度', lblSplatter: '飛濺・墨點',
      lblSmooth: '平滑', lblTiltSens: '傾斜靈敏度', lblTwistSens: '旋轉靈敏度', lblCurve: '筆壓曲線',
      lblBgColor: '背景色', lblPaperImg: '紙紋圖片', lblGuideImg: '格線・範本',
      lblUnderlayOp: '底圖濃淡',
      toastTiltCalibrated: '已校準垂直（X {x}° / Y {y}°）',
      toastCanvasResized: '紙張尺寸已變更 ({w}×{h})',
      toastSwitchedBrush: '已切換至{label}',
      toastSvgSaved: '已儲存 SVG（{count} 筆）',
      toastSplitSvgSaved: '已儲存分版 SVG（{count} 版）',
      toastCustomBrushSaved: '已儲存自訂毛筆',
      toastCustomBrushLoaded: '已載入自訂毛筆',
      btnNewDocConfirm: '再次點擊確認重設',
      toastNewDocDone: '已重設為空白畫布',
      inkInfiniteVal: '常潤 ∞',
      inkRemainVal: '墨量 {pct}%',
      inkEmptyTip: '墨已耗盡 — 點擊或按 R 蘸墨',
      layerVisibleTip: '顯示中',
      layerHiddenTip: '已隱藏',
      layerRenameTip: '雙擊重新命名',
      layerDotTip: '{name}',
      hwPressureTip: '真實筆壓模式',
      hwPseudoTip: '模擬筆壓模式',
      hwTiltTip: '支援傾斜感測',
      hwTwist: '旋轉',
      hwTwistTip: '支援筆身旋轉感測',
      swatchTip: '{name}',
      paperTabTex: '紙質',
      paperTabPage: '頁面・格線',
      newDocTip: '開新畫布',
      projectsBtn: '專案',
      projectsModalTitle: '專案',
      projectTitlePlaceholder: '作品名稱',
      btnProjectSaveOverwrite: '覆蓋儲存',
      btnProjectSaveNew: '新增儲存',
      btnProjectExportFile: '匯出檔案',
      btnProjectImportFile: '匯入檔案',
      projectUnsavedHint: '未儲存的畫布',
      projectEditingHint: '編輯中：{title}',
      projectUntitled: '無題',
      projectBadgeActive: '編輯中',
      projectOpen: '開啟',
      projectPreview: '放大',
      projectPreviewTip: '快速預覽',
      projectDuplicate: '複製',
      projectDelete: '刪除',
      projectDeleteConfirmShort: '確認',
      projectExportOne: '匯出檔案',
      projectRenameTip: '雙擊重新命名',
      projectCopySuffix: '(副本)',
      projectsEmpty: '暫無儲存的專案。',
      toastProjectSaved: '已儲存「{title}」',
      toastProjectOverwritten: '已覆蓋儲存「{title}」',
      toastProjectOpened: '已開啟「{title}」',
      toastProjectRenamed: '已修改作品名稱',
      toastProjectDuplicated: '已複製專案',
      toastProjectDeleted: '已刪除專案',
      toastProjectDeleteConfirm: '再次點擊確認刪除',
      toastProjectExported: '已匯出專案檔案',
      toastProjectImported: '已匯入「{title}」',
      toastProjectSaveFailed: '儲存失敗',
      toastProjectLoadFailed: '無法載入專案',
      toastProjectImportInvalid: '不支援的專案檔案',
      wipeInkTip: '刮去多餘墨汁',
      helpBtnTip: '說明・版本',
      envSlotsTitle: '常用設定',
      btnAddEnvSlot: '＋ 新增',
      presetJsonHead: '環境設定 JSON',
      layerColorPopTitle: '此圖層顏色',
      layerColorCustom: '自訂色',
      layerColorChangeTip: '更改此圖層顏色',
      sealColorChangeTip: '更改落款顏色',
      sealGlyph: '印',
      brushRackHint: '雙擊重新命名',
      updateToastMsg: '有新版本可用',
      btnUpdateReload: '重新載入'
    },
    'zh-Hans': {
      docTitle: 'bokuseki',
      undo: '撤销 (Ctrl+Z)', redo: '重做 (Ctrl+Y)', clear: '清除图层',
      penOnly: '仅限触控笔', paperBtn: '纸张・尺寸・格线',
      orient: '横竖切换', brush3d: '笔锋引导',
      layers: '图层', settings: '设置', exportBtn: '导出',
      brush: '毛笔 (B) / Shift: 直线', waterBrush: '水笔 (W)',
      eraser: '吸水纸 (E)', seal: '落款 (S)',
      color: '墨色・颜彩', inkstone: '蘸墨 (R)',
      brushSize: '笔触粗细', inkShade: '墨色・水量',
      waterJar: '水量・晕染', hairTip: '毛笔・毛质・锋长 (1-4)',
      rack_chufude: '条幅', rack_kofude: '小楷', rack_kana: '假名', rack_tenrei: '篆隶',
      rackTip_chufude: '条幅 (1) — 兼毫・中锋・200px',
      rackTip_kofude: '小楷 (2) — 狼毫・短锋・10px',
      rackTip_kana: '假名 (3) — 狼毫・长锋・22px',
      rackTip_tenrei: '篆隶 (4) — 羊毫・短锋・84px',
      hair_langhao: '狼毫・硬', hair_jianhao: '兼毫・中', hair_yanghao: '羊毫・柔',
      hairLbl_langhao: '狼毫', hairLbl_jianhao: '兼毫', hairLbl_yanghao: '羊毫',
      tip_short: '短锋', tip_medium: '中锋', tip_long: '长锋',
      tipLbl_short: '短锋', tipLbl_medium: '中锋', tipLbl_long: '长锋',
      lblHairStiff: '笔锋硬度', lblTipLen: '笔锋长度', lblSplitEase: '分叉程度',
      fineSummary: '笔的微调', rackAddTip: '以当前设置新增笔槽（最多8个）', rackResetTip: '恢复为默认4个笔槽', rackShareTip: '复制此笔设置的分享链接',
      metallicToggleText: '箔', metallicTip: '箔',
      lblSheenText: '光泽', lblCustomColorEdit: '编辑调色板颜色', ttlPlatesSection: '图层',
      newPlateTitle: '新建图层', newPlateTip: '选择调色板颜色以绘制新图层',
      railAddColorTip: '{name}（添加新图层）',
      newPlateNextColor: '用{name}绘制', newPlateChooseColor: '选择颜色添加',
      newPlateModePill: '绘制至新图层', editingPlateModePill: '绘制・更改「{name}」',
      newLayerBadge: '添加',
      backToNewPlate: '添加', customPlateColorEdit: '自定义此图层颜色',
      plateInspectorHint: '点击下方图层可更改颜色、不透明度与混合模式',
      splitTip: '分叉', sheenTip: '光泽（0%: 松烟 / 100%: 油烟）',
      infInkTip: '不枯墨', resetPalTip: '重置调色盘',
      tabLayers: '图层', tabSettings: '设置',
      btnAddLayer: '+ 新增', btnMergeLayer: '合并', btnDelLayer: '删除',
      lblLayerOp: '不透明度', lblLayerBlend: '混合',
      optBlendNormal: '正常', optBlendMultiply: '正片叠底', optBlendDarken: '变暗', optBlendBurn: '颜色加深', optBlendScreen: '滤色', optBlendOverlay: '叠加',
      lblDiagType: '输入 / 笔压', lblDiagTilt: '倾斜 / 校准',
      ttlBrushFine: '输入与修正', ttlTiltCal: '笔身垂直校准', ttlPaperUnderlay: '纸张与底图',
      lblLanguage: '语言', lblPresetJson: '环境设置 JSON',
      btnExportPreset: '保存 JSON', btnImportPreset: '导入 JSON', btnCopyShareUrl: '复制分享链接', hwPressure: '压感', hwPseudo: '模拟压感', hwTilt: '倾斜', hwCalBtn: '校准', hwCalBtnDone: '已校准', pseudoCurveNote: '模拟压感中', curveHint: '点击新增 · 拖动调整 · 双击删除', calModalTitle: '笔压校准', calTabPressure: '压感', calTabTilt: '倾斜', btnCalRetry: '重来', btnCalClear: '清除', btnCalApply: '应用', calTiltPrompt: '将触控笔直立并记录', calStepLight: '1/3 轻画一笔', calStepMid: '2/3 正常画一笔', calStepHeavy: '3/3 重压一笔', calStepDone: '试写确认', toastShareCopied: '已复制分享链接', toastShareLoaded: '已载入链接设置',
      btnCalTilt: '设为垂直 (C)', btnResetTilt: '重置',
      btnResetPaperBg: '重置', btnApplySheetSize: '应用',
      btnLoadPaperTex: '载入', btnClearPaperTex: '清除',
      btnLoadGuideImg: '载入', btnClearGuideImg: '清除',
      btnLoadSealImg: '载入', btnClearSealImg: '清除',
      btnExportPNG: 'PNG', btnExportSVG: 'SVG', btnExportSplitSVG: '分版 SVG',
      lblPaperSize: '尺寸', lblGuideMode: '格线',
      lblColsRows: '列×行', lblMargin: '留白', lblOpacity: '浓淡', lblGuideColor: '线色',
      lblSealImg: '印章图', lblSealText: '印文', lblSealShape: '形状',
      lblSealStyle: '刻法', lblSealChip: '击边', lblSealSize: '大小',
      optSizeDefault: '标准 (1600×1131)', optSizeHanshi: '半纸 (1350×1800)',
      optSizeHansetsu: '条幅 (700×2400)', optSizeTanzaku: '诗笺 (420×2040)',
      optSizeShikishi: '卡纸 (1440×1620)', optSizeSquare: '正方形 (1500×1500)',
      optSizeCustom: '自定义',
      optGuideNone: '无', optGuideKeishiV: '竖行格',
      optGuideKeishiH: '横行格', optGuideMizige: '米字格', optGuideJiugong: '九宫格',
      optGcAuto: '自动', optGcShu: '朱红', optGcAi: '靛蓝',
      optGcCha: '茶褐', optGcSumi: '墨灰',
      optSealSquare: '方印', optSealCircle: '圆印',
      optSealHakubun: '白文', optSealShubun: '朱文',
      btnCurveReset: '重置', btnCustomBrushApply: '自定义笔', btnCustomBrushSave: '＋保存', btnNewDoc: '新建画布', lblPaperBleed: '晕染', bleed_0: '无', bleed_low: '弱', bleed_std: '中', bleed_high: '强',
      lblInkCap: '含墨量', lblDryStr: '飞白强度', lblSplatter: '飞溅・墨点',
      lblSmooth: '平滑', lblTiltSens: '倾斜灵敏度', lblTwistSens: '旋转灵敏度', lblCurve: '笔压曲线',
      lblBgColor: '背景色', lblPaperImg: '纸纹图片', lblGuideImg: '格线・范本',
      lblUnderlayOp: '底图浓淡',
      toastTiltCalibrated: '已校准垂直（X {x}° / Y {y}°）',
      toastCanvasResized: '纸张尺寸已变更 ({w}×{h})',
      toastSwitchedBrush: '已切换至{label}',
      toastSvgSaved: '已保存 SVG（{count} 笔）',
      toastSplitSvgSaved: '已保存分版 SVG（{count} 版）',
      toastCustomBrushSaved: '已保存自定义毛笔',
      toastCustomBrushLoaded: '已载入自定义毛笔',
      btnNewDocConfirm: '再次点击确认重置',
      toastNewDocDone: '已重置为空白画布',
      inkInfiniteVal: '常润 ∞',
      inkRemainVal: '墨量 {pct}%',
      inkEmptyTip: '墨已耗尽 — 点击或按 R 蘸墨',
      layerVisibleTip: '显示中',
      layerHiddenTip: '已隐藏',
      layerRenameTip: '双击重命名',
      layerDotTip: '{name}',
      hwPressureTip: '真实笔压模式',
      hwPseudoTip: '模拟笔压模式',
      hwTiltTip: '支持倾斜传感',
      hwTwist: '旋转',
      hwTwistTip: '支持笔身旋转传感',
      swatchTip: '{name}',
      paperTabTex: '纸质',
      paperTabPage: '页面・格线',
      newDocTip: '新建画布',
      projectsBtn: '项目',
      projectsModalTitle: '项目',
      projectTitlePlaceholder: '作品名称',
      btnProjectSaveOverwrite: '覆盖保存',
      btnProjectSaveNew: '新建保存',
      btnProjectExportFile: '导出文件',
      btnProjectImportFile: '导入文件',
      projectUnsavedHint: '未保存的画布',
      projectEditingHint: '编辑中：{title}',
      projectUntitled: '无题',
      projectBadgeActive: '编辑中',
      projectOpen: '打开',
      projectPreview: '放大',
      projectPreviewTip: '快速预览',
      projectDuplicate: '复制',
      projectDelete: '删除',
      projectDeleteConfirmShort: '确认',
      projectExportOne: '导出文件',
      projectRenameTip: '双击重命名',
      projectCopySuffix: '(副本)',
      projectsEmpty: '暂无保存的项目。',
      toastProjectSaved: '已保存“{title}”',
      toastProjectOverwritten: '已覆盖保存“{title}”',
      toastProjectOpened: '已打开“{title}”',
      toastProjectRenamed: '已修改作品名称',
      toastProjectDuplicated: '已复制项目',
      toastProjectDeleted: '已删除项目',
      toastProjectDeleteConfirm: '再次点击确认删除',
      toastProjectExported: '已导出项目文件',
      toastProjectImported: '已导入“{title}”',
      toastProjectSaveFailed: '保存失败',
      toastProjectLoadFailed: '无法载入项目',
      toastProjectImportInvalid: '不支持的项目文件',
      wipeInkTip: '刮去多余墨汁',
      helpBtnTip: '帮助・版本',
      envSlotsTitle: '常用设置',
      btnAddEnvSlot: '＋ 新增',
      presetJsonHead: '环境设置 JSON',
      layerColorPopTitle: '此图层颜色',
      layerColorCustom: '自定义',
      layerColorChangeTip: '更改此图层颜色',
      sealColorChangeTip: '更改落款颜色',
      sealGlyph: '印',
      brushRackHint: '双击重命名',
      updateToastMsg: '有新版本可用',
      btnUpdateReload: '重新载入'
    }
  };

  const TOAST_MAP = {
    '墨をつぎました': { en: 'Ink refilled', 'zh-Hant': '已蘸墨', 'zh-Hans': '已蘸墨' },
    '墨が切れました（硯ボタンをタップして墨つぎ）': { en: 'Out of ink (tap the inkstone to refill)', 'zh-Hant': '墨已耗盡（點按硯台蘸墨）', 'zh-Hans': '墨已耗尽（点按砚台蘸墨）' },
    'PNGを保存しました': { en: 'PNG saved', 'zh-Hant': '已儲存 PNG', 'zh-Hans': '已保存 PNG' },
    '現在のレイヤーを消去しました': { en: 'Layer cleared', 'zh-Hant': '已清除目前圖層', 'zh-Hans': '已清除当前图层' },
    'パレットを初期色に戻しました': { en: 'Palette reset', 'zh-Hant': '已重設調色盤', 'zh-Hans': '已重置调色盘' },
    '標準の和紙に戻しました': { en: 'Reset to default paper', 'zh-Hant': '已重設為預設紙張', 'zh-Hans': '已重置为默认纸张' },
    'レイヤーを追加しました': { en: 'Layer added', 'zh-Hant': '已新增圖層', 'zh-Hans': '已新增图层' },
    'レイヤーを削除しました': { en: 'Layer deleted', 'zh-Hant': '已刪除圖層', 'zh-Hans': '已删除图层' },
    '最後のレイヤーは削除できません': { en: 'Cannot delete the last layer', 'zh-Hant': '無法刪除最後一個圖層', 'zh-Hans': '无法删除最后一个图层' },
    '筆圧キャリブレーションを筆圧曲線へ反映しました': { en: 'Calibration applied to pressure curve', 'zh-Hant': '已將壓感校準套用至筆壓曲線', 'zh-Hans': '已将压感校准应用到笔压曲线' },
    '印画像を読み込みました': { en: 'Seal image loaded', 'zh-Hant': '已載入印章圖片', 'zh-Hans': '已载入印章图片' },
    '印画像を解除しました': { en: 'Seal image cleared', 'zh-Hant': '已清除印章圖片', 'zh-Hans': '已清除印章图片' },
    '紙画像を読み込みました': { en: 'Paper texture loaded', 'zh-Hant': '已載入紙紋圖片', 'zh-Hans': '已载入纸纹图片' },
    '罫紙画像を読み込みました': { en: 'Guide image loaded', 'zh-Hant': '已載入格線底圖', 'zh-Hans': '已载入格线底图' },
    '罫紙画像を解除しました': { en: 'Guide image cleared', 'zh-Hant': '已清除格線底圖', 'zh-Hans': '已清除格线底图' },
    '落款を押印しました': { en: 'Seal stamped', 'zh-Hant': '已蓋印落款', 'zh-Hans': '已盖印落款' },
    'ペン専用モード': { en: 'Pen-only mode', 'zh-Hant': '僅限觸控筆模式', 'zh-Hans': '仅限触控笔模式' },
    'タッチ／マウス許可': { en: 'Touch / Mouse enabled', 'zh-Hant': '允許觸控／滑鼠', 'zh-Hans': '允许触摸／鼠标' },
    '書き出すストロークがありません': { en: 'No strokes to export', 'zh-Hant': '沒有可匯出的筆畫', 'zh-Hans': '没有可导出的笔画' },
    '書き出すストロークのある表示レイヤーがありません': { en: 'No visible layers with strokes', 'zh-Hant': '沒有包含筆畫的可見圖層', 'zh-Hans': '没有包含笔画的可见图层' },
    '垂直補正を解除しました': { en: 'Tilt calibration reset', 'zh-Hant': '已重設垂直校準', 'zh-Hans': '已重置垂直校准' },
    'ペンをキャンバス上にかざしてから押してください': { en: 'Hover pen over canvas first', 'zh-Hant': '請先將筆懸停於畫布上方', 'zh-Hans': '请先将笔悬停于画布上方' },
    'JSONの読み込みに失敗しました': { en: 'Failed to load JSON preset', 'zh-Hant': '載入 JSON 失敗', 'zh-Hans': '载入 JSON 失败' },
    '環境プリセット(JSON)を保存しました': { en: 'Settings JSON saved', 'zh-Hant': '已儲存環境設定 JSON', 'zh-Hans': '已保存环境设置 JSON' },
    '環境プリセット(JSON)を読み込みました': { en: 'Settings JSON loaded', 'zh-Hant': '已載入環境設定 JSON', 'zh-Hans': '已载入环境设置 JSON' },
    'もう一度押すと現在レイヤーを消去します': { en: 'Click again to clear current layer', 'zh-Hant': '再次點擊清除目前圖層', 'zh-Hans': '再次点击清除当前图层' },
    '差が小さすぎます。強弱を変えてやり直してください': { en: 'Range too small. Vary pressure and retry', 'zh-Hant': '差異過小，請改變力度重試', 'zh-Hans': '差异过小，请改变力度重试' },
    '筆圧キャリブレーションを適用しました': { en: 'Pressure calibration applied', 'zh-Hant': '已套用筆壓校準', 'zh-Hans': '已应用笔压校准' },
    '筆圧キャリブレーションを解除しました': { en: 'Pressure calibration cleared', 'zh-Hant': '已清除筆壓校準', 'zh-Hans': '已清除笔压校准' },
    'URLを更新しました（アドレスバーからコピーしてください）': { en: 'URL updated (copy from address bar)', 'zh-Hant': '網址已更新（請從網址列複製）', 'zh-Hans': '网址已更新（请从地址栏复制）' },
    '常に潤筆オンのため残量は変わりません': { en: 'Always-wet ink is on; ink level unchanged', 'zh-Hant': '已開啟不枯墨，墨量不會減少', 'zh-Hans': '已开启不枯墨，墨量不会减少' },
    'これ以上は落ちません': { en: 'Ink cannot be wiped any lower', 'zh-Hant': '墨量已達最低，無法再刮除', 'zh-Hans': '墨量已达最低，无法再刮除' },
    '前回の作品を復元しました': { en: 'Restored your previous artwork', 'zh-Hant': '已恢復上次的作品', 'zh-Hans': '已恢复上次的作品' }
  };

  function detectBrowserLanguage(langsInput) {
    let list = [];
    if (Array.isArray(langsInput)) {
      list = langsInput;
    } else if (typeof langsInput === 'string' && langsInput) {
      list = [langsInput];
    } else if (typeof navigator !== 'undefined') {
      if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
        list = navigator.languages;
      } else if (navigator.language) {
        list = [navigator.language];
      }
    }
    for (const raw of list) {
      if (!raw || typeof raw !== 'string') continue;
      const tag = raw.toLowerCase().replace(/_/g, '-');
      if (tag === 'ja' || tag.startsWith('ja-')) return 'ja';
      if (tag.startsWith('zh')) {
        if (tag.includes('hant') || tag.includes('-tw') || tag.includes('-hk') || tag.includes('-mo')) {
          return 'zh-Hant';
        }
        return 'zh-Hans';
      }
      if (tag === 'en' || tag.startsWith('en-')) return 'en';
    }
    return 'en';
  }

  function t(lang, key, params) {
    const dict = I18N[lang] || I18N.ja || {};
    let str = dict[key];
    if (str == null) str = (I18N.ja && I18N.ja[key]) || '';
    if (params && typeof str === 'string') {
      str = str.replace(/\{(\w+)\}/g, (_, k) => (params[k] != null ? String(params[k]) : ''));
    }
    return str;
  }

  function translateToast(lang, msg) {
    const mapped = TOAST_MAP[msg];
    if (mapped && lang && lang !== 'ja' && mapped[lang]) {
      return mapped[lang];
    }
    return msg;
  }

  const COLOR_NAME_MAP = {
    en: { '黒墨': 'Ink Black', '青墨': 'Blue-Black', '朱墨': 'Vermilion', '臙脂': 'Crimson', '藤黄': 'Saffron', '緑青': 'Jade', '本藍': 'Indigo', '紫根': 'Plum', '代赭': 'Sienna', '胡粉': 'Chalk White', '自由色': 'Custom' },
    'zh-Hant': { '黒墨': '黑墨', '青墨': '青墨', '朱墨': '朱墨', '臙脂': '胭脂', '藤黄': '藤黃', '緑青': '石綠', '本藍': '靛藍', '紫根': '紫根', '代赭': '赭石', '胡粉': '胡粉', '自由色': '自訂色' },
    'zh-Hans': { '黒墨': '黑墨', '青墨': '青墨', '朱墨': '朱墨', '臙脂': '胭脂', '藤黄': '藤黄', '緑青': '石绿', '本藍': '靛蓝', '紫根': '紫根', '代赭': '赭石', '胡粉': '胡粉', '自由色': '自定义色' }
  };
  function colorName(lang, name) {
    const m = COLOR_NAME_MAP[lang];
    return (m && m[name]) || name;
  }

  const I18N_HELPER = { t, translateToast, colorName, detectBrowserLanguage };

// UI 4言語（ja / en / zh-Hant / zh-Hans）DOM適用
  function createLanguageApplier(deps) {
    const {
      COLORS,
      I18N,
      el,
      t,
      setCurrentLang,
      disarmNewDoc,
      renderLayerList,
      syncPaperBleedUI,
      updateDeskToolsUI,
      updateHardwareAdaptiveUI,
    } = deps;

  function applyLanguage(lang, opts = {}) {
    const persist = opts.persist !== false;
    const nextLang = I18N[lang] ? lang : 'ja';
    setCurrentLang(nextLang);
    const currentLang = nextLang;
    const d = I18N[currentLang];
    document.documentElement.lang = currentLang;
    document.title = d.docTitle;

    const setTip = (id, key) => {
      const node = document.getElementById(id);
      if (node && d[key]) { node.title = d[key]; node.setAttribute('aria-label', d[key]); }
    };
    const setTxt = (id, key) => {
      const node = document.getElementById(id);
      if (node && d[key]) node.textContent = d[key];
    };
    const setSelTip = (sel, key) => {
      const node = document.querySelector(sel);
      if (node && d[key]) { node.title = d[key]; node.setAttribute('aria-label', d[key]); }
    };

    setTip('btnUndo', 'undo'); setTip('btnRedo', 'redo'); setTip('btnClear', 'clear');
    const newDocBtn = document.getElementById('btnNewDoc');
    if (newDocBtn && d.newDocTip) { newDocBtn.title = d.newDocTip; newDocBtn.setAttribute('aria-label', d.newDocTip); }
    setTip('btnProjects', 'projectsBtn');
    setTip('btnOpenHelp', 'helpBtnTip');
    setTip('wipeInkBtn', 'wipeInkTip');
    setTxt('projectsModalTitle', 'projectsModalTitle');
    setTxt('btnProjectSaveOverwrite', 'btnProjectSaveOverwrite');
    setTxt('btnProjectSaveNew', 'btnProjectSaveNew');
    setTxt('btnProjectExportFile', 'btnProjectExportFile');
    setTxt('btnProjectImportFile', 'btnProjectImportFile');
    setTxt('btnProjectPreviewOpen', 'projectOpen');
    setTxt('envSlotsTitle', 'envSlotsTitle');
    setTxt('btnAddEnvSlot', 'btnAddEnvSlot');
    setTxt('presetJsonHead', 'presetJsonHead');
    const projTitleInput = document.getElementById('projectTitleInput');
    if (projTitleInput && d.projectTitlePlaceholder) {
      projTitleInput.placeholder = d.projectTitlePlaceholder;
    }
    setTip('toolPenOnly', 'penOnly'); setTip('toolPaper', 'paperBtn');
    setTip('btnOrient', 'orient'); setTip('btnBrush3D', 'brush3d');
    setTip('btnSettings', 'settings'); setTip('btnExport', 'exportBtn');
    setTip('toolBrush', 'brush'); setTip('toolWaterBrush', 'waterBrush');
    setTip('toolEraser', 'eraser'); setTip('toolSeal', 'seal');
    setTip('railLayersBtn', 'color'); setTip('inkstoneBtn', 'inkstone');
    setTip('btnBrushSize', 'brushSize'); setTip('btnInkShade', 'inkShade');
    setTip('btnHairTip', 'hairTip');
    setTip('btnResetPalette', 'resetPalTip');
    setTip('btnBrushRackAdd', 'rackAddTip'); setTip('btnBrushRackReset', 'rackResetTip');
    setTip('btnShareBrushUrl', 'rackShareTip');
    setSelTip('#hairSlider', 'lblHairStiff'); setSelTip('#tipSlider', 'lblTipLen');
    setSelTip('#splitSlider', 'lblSplitEase');
    const splitWrap = document.querySelector('#splitSlider') && document.querySelector('#splitSlider').closest('.fine-details-body > div');
    if (splitWrap && d.splitTip) splitWrap.title = d.splitTip;

    ['chufude', 'kofude', 'kana', 'tenrei'].forEach(k => {
      const btn = document.querySelector(`.brush-rack-btn[data-rack="${k}"]`);
      if (btn) {
        if (d['rack_' + k]) btn.textContent = d['rack_' + k];
        if (d['rackTip_' + k]) btn.title = d['rackTip_' + k];
      }
    });
    setSelTip('#hairPopover [data-curve="langhao"]', 'hair_langhao');
    setSelTip('#hairPopover [data-curve="jianhao"]', 'hair_jianhao');
    setSelTip('#hairPopover [data-curve="yanghao"]', 'hair_yanghao');
    setSelTip('#tipPopover [data-tiplen="short"]', 'tip_short');
    setSelTip('#tipPopover [data-tiplen="medium"]', 'tip_medium');
    setSelTip('#tipPopover [data-tiplen="long"]', 'tip_long');
    if (typeof window._syncSheenTip === 'function') {
      const sEl = document.getElementById('sheenSlider');
      window._syncSheenTip(Math.round(Number(sEl ? sEl.value : 50)));
    } else {
      setSelTip('#sheenSlider', 'sheenTip');
      setSelTip('.ink-finish-lbl', 'sheenTip');
    }
    setTip('lblMetallicToggle', 'metallicTip');
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const k = el.getAttribute('data-i18n');
      if (k && d[k]) el.textContent = d[k];
    });
    const infLbl = document.querySelector('label[for="infiniteInk"]');
    if (infLbl && d.infInkTip) { infLbl.title = d.infInkTip; infLbl.setAttribute('aria-label', d.infInkTip); }

    ['tabLayers', 'tabSettings', 'paperTabTex', 'paperTabPage',
     'ttlBrushFine', 'ttlTiltCal', 'ttlPaperUnderlay', 'lblLanguage', 'lblPresetJson',
     'lblHairStiff', 'lblTipLen', 'lblSplitEase', 'metallicToggleText',
     'lblSheenText', 'lblCustomColorEdit', 'ttlPlatesSection',
     'btnCalTilt', 'btnResetTilt',
     'btnResetPaperBg', 'btnApplySheetSize', 'btnLoadPaperTex', 'btnClearPaperTex',
     'btnLoadGuideImg', 'btnClearGuideImg', 'btnLoadSealImg', 'btnClearSealImg',
     'btnCurveReset', 'btnCustomBrushApply', 'btnCustomBrushSave', 'lblPaperBleed',
     'calModalTitle', 'calTabPressure', 'calTabTilt', 'btnCalRetry', 'btnCalClear', 'btnCalApply', 'pseudoCurveNote'].forEach(id => setTxt(id, id));
    setTxt('btnExportPresetLabel', 'btnExportPreset');
    setTxt('btnImportPresetLabel', 'btnImportPreset');
    const cHint = document.querySelector('.curve-hint');
    if (cHint && d.curveHint) cHint.textContent = d.curveHint;
    const pSpan = document.querySelector('#hwItemPressure span');
    if (pSpan && d.hwPressure) pSpan.textContent = d.hwPressure;
    const psSpan = document.querySelector('#hwItemPseudo span');
    if (psSpan && d.hwPseudo) psSpan.textContent = d.hwPseudo;
    const tSpan = document.querySelector('#hwItemTilt span');
    if (tSpan && d.hwTilt) tSpan.textContent = d.hwTilt;
    const twSpan = document.querySelector('#hwItemTwist > span:last-child');
    if (twSpan && d.hwTwist) twSpan.textContent = d.hwTwist;
    const tiltPr = document.querySelector('#calPaneTilt .cal-instruction');
    if (tiltPr && d.calTiltPrompt) tiltPr.textContent = d.calTiltPrompt;
    if (typeof updateHardwareAdaptiveUI === 'function') updateHardwareAdaptiveUI();
    if (typeof disarmNewDoc === 'function') disarmNewDoc();

    const splitBtn = el.btnExportSplitSVG;
    if (splitBtn && splitBtn.lastChild && splitBtn.lastChild.nodeType === 3) {
      splitBtn.lastChild.nodeValue = d.btnExportSplitSVG;
    }

    const setOpt = (selId, val, key) => {
      const sel = document.getElementById(selId);
      if (!sel) return;
      const opt = sel.querySelector(`option[value="${val}"]`);
      if (opt && d[key]) opt.textContent = d[key];
    };
    setOpt('layerBlend', 'source-over', 'optBlendNormal');
    setOpt('layerBlend', 'multiply', 'optBlendMultiply');
    setOpt('layerBlend', 'darken', 'optBlendDarken');
    setOpt('layerBlend', 'color-burn', 'optBlendBurn');
    setOpt('layerBlend', 'screen', 'optBlendScreen');
    setOpt('layerBlend', 'overlay', 'optBlendOverlay');
    setOpt('paperSizePreset', 'default', 'optSizeDefault');
    setOpt('paperSizePreset', 'hanshi', 'optSizeHanshi');
    setOpt('paperSizePreset', 'hansetsu', 'optSizeHansetsu');
    setOpt('paperSizePreset', 'tanzaku', 'optSizeTanzaku');
    setOpt('paperSizePreset', 'shikishi', 'optSizeShikishi');
    setOpt('paperSizePreset', 'square', 'optSizeSquare');
    setOpt('paperSizePreset', 'custom', 'optSizeCustom');
    setOpt('guideMode', 'none', 'optGuideNone');
    setOpt('guideMode', 'keishi-v', 'optGuideKeishiV');
    setOpt('guideMode', 'keishi-h', 'optGuideKeishiH');
    setOpt('guideMode', 'mizige', 'optGuideMizige');
    setOpt('guideMode', 'jiugong', 'optGuideJiugong');
    setOpt('guideColorMode', 'auto', 'optGcAuto');
    setOpt('guideColorMode', 'shu', 'optGcShu');
    setOpt('guideColorMode', 'ai', 'optGcAi');
    setOpt('guideColorMode', 'cha', 'optGcCha');
    setOpt('guideColorMode', 'sumi', 'optGcSumi');
    setOpt('sealShape', 'square', 'optSealSquare');
    setOpt('sealShape', 'circle', 'optSealCircle');
    setOpt('sealStyle', 'hakubun', 'optSealHakubun');
    setOpt('sealStyle', 'shubun', 'optSealShubun');

    const setRowLabel = (matchForId, key) => {
      const elTarget = document.getElementById(matchForId);
      if (!elTarget || !d[key]) return;
      const row = elTarget.closest('.row');
      const lbl = (row && row.querySelector('label')) || document.querySelector(`label[for="${matchForId}"]`);
      if (lbl) lbl.textContent = d[key];
      if (elTarget.matches && elTarget.matches('input[type="range"]')) elTarget.setAttribute('aria-label', d[key]);
    };
    setRowLabel('layerOpacity', 'lblLayerOp');
    setRowLabel('layerBlend', 'lblLayerBlend');
    setRowLabel('diagTilt', 'lblDiagTilt');
    setRowLabel('paperSizePreset', 'lblPaperSize');
    setRowLabel('guideMode', 'lblGuideMode');
    setRowLabel('guideCols', 'lblColsRows');
    setRowLabel('guideMargin', 'lblMargin');
    setRowLabel('guideOpacity', 'lblOpacity');
    setRowLabel('guideColorMode', 'lblGuideColor');
    setRowLabel('btnLoadSealImg', 'lblSealImg');
    setRowLabel('sealText', 'lblSealText');
    setRowLabel('sealShape', 'lblSealShape');
    setRowLabel('sealStyle', 'lblSealStyle');
    setRowLabel('sealChip', 'lblSealChip');
    setRowLabel('sealSize', 'lblSealSize');
    setRowLabel('inkCap', 'lblInkCap');
    setRowLabel('dryStrength', 'lblDryStr');
    setRowLabel('splatterStrength', 'lblSplatter');
    setRowLabel('smoothLevel', 'lblSmooth');
    setRowLabel('tiltSens', 'lblTiltSens');
    setRowLabel('twistSens', 'lblTwistSens');
    setRowLabel('customPaperBg', 'lblBgColor');
    setRowLabel('btnLoadPaperTex', 'lblPaperImg');
    setRowLabel('btnLoadGuideImg', 'lblGuideImg');
    setRowLabel('guideImgOpacity', 'lblUnderlayOp');

    const curveBoxLbl = document.querySelector('.curve-box .row label');
    if (curveBoxLbl && d.lblCurve) curveBoxLbl.textContent = d.lblCurve;

    document.querySelectorAll('.lang-opt-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.lang === currentLang);
    });
    document.querySelectorAll('.swatch').forEach(btn => {
      const idx = parseInt(btn.dataset.idx, 10);
      if (!isNaN(idx) && COLORS[idx]) {
        btn.title = t('swatchTip', { name: I18N_HELPER.colorName(currentLang, COLORS[idx].name) });
      }
    });
    if (typeof updateDeskToolsUI === 'function') updateDeskToolsUI();
    if (typeof renderLayerList === 'function') renderLayerList();
    if (typeof syncPaperBleedUI === 'function') syncPaperBleedUI();
    if (persist) {
      try { localStorage.setItem('bokuseki_lang', currentLang); } catch (_) {}
    }
  }

    return applyLanguage;
  }

export { I18N, TOAST_MAP, I18N_HELPER, detectBrowserLanguage, createLanguageApplier };
