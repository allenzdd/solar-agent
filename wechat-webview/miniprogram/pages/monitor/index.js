// 保持与 1.0.3 一致的最小实现。
// 两条 iOS 红线（均已实测踩坑，勿回退）：
// 1. web-view 的 src 必须静态直写，动态 setData 绑定会触发 e.webviewId 黑屏；
// 2. web-view 节点不可包 wx:if / 不可动态增删，否则触发
//    "routeDone with a webviewId xxx is not found"（1.1.0 踩坑，1.1.1 回退）。
Page({})