// 空锚点组件：唯一作用是让页面存在"被使用的自定义组件"。
// 开发者工具编译时会开启 lazyCodeLoading=requiredComponents（按需注入），
// 纯 web-view 页面无自定义组件时 iOS 不注入任何代码，导致 __wxAppCode__ 未定义而黑屏。
// 引入本组件后按需注入有代码可注入，__wxAppCode__ 正常定义。勿删。
Component({})