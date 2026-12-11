"use strict";

const themeGroups = [
  ["窗口与卡片", [
    ["bg", "窗口背景"], ["glow-a", "左侧背景光"], ["glow-b", "右侧背景光"], ["title", "标题栏"],
    ["header", "工具栏"], ["paper", "通用卡片"], ["calendar", "月历卡片"], ["sidebar", "右侧卡片"],
    ["progress", "进度卡片"], ["raised", "内嵌底色"], ["line", "分隔线"], ["shadow", "阴影"],
  ]],
  ["文字与控件", [
    ["ink", "正文"], ["muted", "次要文字"], ["soft", "淡文字"], ["accent", "主要按钮"],
    ["on-accent", "主要按钮文字"], ["accent-ink", "强调文字"], ["accent-wash", "选中项"],
    ["nav", "导航底色"], ["button", "普通按钮"], ["button-hover", "悬停状态"], ["input", "输入框"],
    ["menu", "右键菜单"], ["modal", "弹窗"], ["backdrop", "弹窗遮罩"],
  ]],
  ["日期与状态", [
    ["day", "日期格"], ["day-hover", "日期悬停"], ["day-active", "选中日期"],
    ["outside", "跨月日期格"], ["today", "今天标记"], ["bar-blend", "色条调和色"], ["bar-ink", "色条文字"],
    ["due", "截稿标记"], ["node", "节点标记"], ["danger", "逾期和删除文字"], ["danger-wash", "警示底色"],
    ["ring-track", "进度环底色"], ["ring-fill", "进度环已完成"],
  ]],
];

const dayColors = {
  bg:"#f3eee6", "glow-a":"#f8e8d9", "glow-b":"#edeedb", title:"#fbf7f0", header:"#fffaf2",
  paper:"#fffbf6", calendar:"#fffdf7", sidebar:"#fffaf3", progress:"#fbf5e9", raised:"#f3ebde",
  ink:"#392d25", muted:"#6e594c", soft:"#786b5d", line:"#e6d9c9",
  accent:"#754b3d", "on-accent":"#fffaf5", "accent-ink":"#6c4032", "accent-wash":"#eddfd2",
  nav:"#f2ebe1", button:"#fffaf4", "button-hover":"#f3e5d8", input:"#fffcf7",
  day:"#f7f2e9", "day-hover":"#f1e7d9", "day-active":"#f0dfce", outside:"#fbf7f0", today:"#835c43",
  menu:"#fffaf3", modal:"#fffaf4", backdrop:"#3c3027", danger:"#943d48", "danger-wash":"#f8e5e5",
  due:"#9e5362", node:"#4e7666", "bar-blend":"#f6eee1", "bar-ink":"#392f2a",
  "ring-track":"#eadccd", "ring-fill":"#90614c", shadow:"#684836",
};
const nightColors = {
  bg:"#211e1e", "glow-a":"#352822", "glow-b":"#242d27", title:"#242022", header:"#2d2628",
  paper:"#312b29", calendar:"#312a29", sidebar:"#342d29", progress:"#302924", raised:"#3b322d",
  ink:"#f4e9de", muted:"#d0bbae", soft:"#b8a99d", line:"#524139", accent:"#dfb59e", "on-accent":"#32241e",
  "accent-ink":"#f5c8b3", "accent-wash":"#4d3933", nav:"#382e2b", button:"#382e2b",
  "button-hover":"#493a34", input:"#332b28", day:"#3b312e", "day-hover":"#473a32",
  "day-active":"#594035", outside:"#352c2a", today:"#e7b9a0",
  menu:"#382f2c", modal:"#342c29", backdrop:"#151016", danger:"#ffb7c1", "danger-wash":"#503439",
  due:"#e793ab", node:"#9ac6ae", "bar-blend":"#3f322e", "bar-ink":"#fff2e7",
  "ring-track":"#503e35", "ring-fill":"#e1ac92", shadow:"#120e0e",
};
const themePresets = {
  ivory: { label:"象牙纸", samples:["#f3eee6","#754b3d","#d8ae8b"], day:{}, night:{} },
  rose: { label:"莓果奶油", samples:["#f8ebec","#a14b62","#e3aab4"],
    day:{bg:"#f8ebec","glow-a":"#fae2e7","glow-b":"#f3e9de",title:"#fcf0ee",header:"#fff5f3",paper:"#fffbf9",calendar:"#fff9f7",sidebar:"#fff4f3",progress:"#fff1ee",raised:"#f7e8e9",ink:"#472e38",muted:"#785464",line:"#ebd5da",accent:"#a14b62","accent-ink":"#82374d","accent-wash":"#f5dce2",nav:"#f7e5e9",button:"#fff8f6","button-hover":"#f6e1e5",input:"#fffaf8",day:"#fbefef","day-hover":"#f7e2e6","day-active":"#f4d9e1",outside:"#fcf5f4",today:"#a14b62",menu:"#fff7f4",modal:"#fff7f5","bar-blend":"#fbebee","ring-track":"#efdade","ring-fill":"#ad5970"},
    night:{bg:"#2a2028","glow-a":"#3c2834","glow-b":"#342830",title:"#30232b",header:"#382936",paper:"#3d2d38",calendar:"#3c2c37",sidebar:"#402e39",progress:"#3b2a34",raised:"#4b3542",ink:"#f8e9ee",muted:"#d8bbc8",line:"#604653",accent:"#edabc0","accent-ink":"#ffbdd1","on-accent":"#3a212e","accent-wash":"#593a4b",nav:"#483240",button:"#47313d","button-hover":"#543948",input:"#42313e",day:"#483442","day-hover":"#54394a","day-active":"#654455",outside:"#412f3c",today:"#efafc3",menu:"#42313f",modal:"#3f2d39","ring-track":"#5c4150","ring-fill":"#edabc0"} },
  moss: { label:"苔绿墨黑", samples:["#e9efe1","#365339","#b5cb72"],
    day:{bg:"#e9efe1","glow-a":"#e0eaca","glow-b":"#e9eee1",title:"#eef2e8",header:"#f4f7ee",paper:"#fafcf4",calendar:"#f9fbf4",sidebar:"#f1f6ea",progress:"#eef3e2",raised:"#e7efdc",ink:"#24342a",muted:"#50634f",soft:"#64745b",line:"#d5e2ca",accent:"#365339","accent-ink":"#2e522f","accent-wash":"#dfebcf",nav:"#e9efdb",button:"#f7faef","button-hover":"#e6efda",input:"#fbfcf7",day:"#f0f5e9","day-hover":"#e8f0df","day-active":"#dceacc",outside:"#f5f8ee",today:"#476b48",menu:"#f8faef",modal:"#f7faef",node:"#365e48","bar-blend":"#edf4e2","ring-track":"#dce9cf","ring-fill":"#608753"},
    night:{bg:"#161e19","glow-a":"#233526","glow-b":"#283025",title:"#1b241e",header:"#222d24",paper:"#26322a",calendar:"#243027",sidebar:"#28352a",progress:"#29362b",raised:"#313f30",ink:"#edf4e6",muted:"#c0d1b7",line:"#425447",accent:"#b8cf88","on-accent":"#222d1b","accent-ink":"#d0e49f","accent-wash":"#394c34",nav:"#2b382b",button:"#2d3b2e","button-hover":"#3a4b38",input:"#243227",day:"#2c3a2e","day-hover":"#354634","day-active":"#485d3b",outside:"#28342b",today:"#c3d894",menu:"#29382c",modal:"#28342a",node:"#b8cf88","bar-blend":"#313c2d","ring-track":"#41543d","ring-fill":"#b8cf88"} },
  mist: { label:"雾蓝", samples:["#edf1f5","#315d79","#adc7e0"],
    day:{bg:"#edf1f5","glow-a":"#e7eff8","glow-b":"#e8f1ef",title:"#f2f7fb",header:"#fdfefe",paper:"#fdfefe",calendar:"#fdfefe",sidebar:"#fcfefe",progress:"#f6fafd",raised:"#eef4f8",ink:"#253747",muted:"#526778",soft:"#6b7f90",line:"#dce6ee",accent:"#315d79","accent-ink":"#23475e","accent-wash":"#e0edf6",nav:"#ecf2f7",button:"#fafdff","button-hover":"#e8f1f8",input:"#ffffff",day:"#f4f7fa","day-hover":"#eaf2f8","day-active":"#e0edf7",outside:"#fafbfd",today:"#346282",menu:"#fbfdff",modal:"#fcfeff","bar-blend":"#edf4fa","ring-track":"#dae8f4","ring-fill":"#527e9e"},
    night:{bg:"#1b252f","glow-a":"#263744","glow-b":"#25363a",title:"#202b36",header:"#253441",paper:"#293946",calendar:"#293845",sidebar:"#2c3a46",progress:"#2b3945",raised:"#334756",ink:"#edf4fb",muted:"#b9ccd9",line:"#435c70",accent:"#98c3e5","on-accent":"#1b3447","accent-ink":"#b5ddf6","accent-wash":"#3b5266",nav:"#2e4152",button:"#304252","button-hover":"#3c5264",input:"#2c3e4d",day:"#324654","day-hover":"#3a4f5f","day-active":"#405e76",outside:"#2d3d4a",today:"#a6d0ea",menu:"#304352",modal:"#2b3d4b","bar-blend":"#33495b","ring-track":"#3d5567","ring-fill":"#98c3e5"} },
  orchid: { label:"鸢尾与莓粉", samples:["#eeeafa","#6552a7","#d58eb8"],
    day:{bg:"#eeeafa","glow-a":"#e9e3fe","glow-b":"#f9e7f1",title:"#f5f0fc",header:"#faf6ff",paper:"#fdfaff",calendar:"#fdfbff",sidebar:"#faf5fc",progress:"#f6eefb",raised:"#eee6f7",ink:"#352b4d",muted:"#645575",line:"#e0d5ef",accent:"#6552a7","accent-ink":"#5e4b97","accent-wash":"#e8def6",nav:"#eee7f7",button:"#fbf7ff","button-hover":"#efe5fa",input:"#fefbff",day:"#f5effb","day-hover":"#eee5f8","day-active":"#eaddf5",outside:"#faf6fd",today:"#725aab",menu:"#fbf6ff",modal:"#fbf6ff",due:"#a14f78",node:"#6550a5","bar-blend":"#f3ebfc","ring-track":"#e8dcf4","ring-fill":"#8e6bb9"},
    night:{bg:"#251f32","glow-a":"#362849","glow-b":"#342530",title:"#2b2338",header:"#322943",paper:"#3a304c",calendar:"#382e4a",sidebar:"#3b2e46",progress:"#3a2e48",raised:"#463758",ink:"#f3eaf9",muted:"#d0bfdc",line:"#574765",accent:"#c6acee","on-accent":"#2e2142","accent-ink":"#ddc9fb","accent-wash":"#534167",nav:"#443554",button:"#453755","button-hover":"#523f63",input:"#3e3150",day:"#423554","day-hover":"#4d3c60","day-active":"#624b78",outside:"#3d314e",today:"#d1b7f7",menu:"#443654",modal:"#3c304d",due:"#f5b1d2",node:"#c3adef","bar-blend":"#473956","ring-track":"#554363","ring-fill":"#c6acee"} },
};

function themeColors(preset, mode) {
  return { ...(mode === "night" ? nightColors : dayColors), ...themePresets[preset][mode] };
}
