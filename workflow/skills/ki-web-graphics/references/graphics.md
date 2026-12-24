# 生成图形与 GLSL

## 从图案到可复现结果

图案由几何单元、取样坐标、连续场和离散规则组成。先把主视觉要求落实到其中一项。如控制疏密方向，先约定屏幕 y 向下或立面 Z 向上，再以顶部、中部、底部三个样本核对。需要变化时固定其他变量，用同一视野比较。自定义图案可将单元换为线、孔、肋或矢量轮廓，保留可再生成的源代码和参数。

查看器的 SVG 以左上为原点，宽高 1500 × 1000。源代码 [viewer.js](../assets/viewer.js) 中着色器的 st.y 与 SVG 的 y 相反，导出前按同一格心和行列数对齐。同步修改着色器和 svg() 中的场函数，检查极小、极大半径及临界配色。SVG 与 WebGL 浮点和抗锯齿实现不同，逐格几何和色带优先于像素相等。

用 `python scripts/build.py "恢复.html" --from-svg "图案.svg"` 恢复此工具导出的图案。默认暂停，复位返回保存的那一帧。恢复依据是 SVG 内的参数，后续手工改的轮廓和颜色要另存保留。

## 根据要求编写 shader

- 2D 屏幕特效用 ShaderMaterial 加正交平面，参数用 uniform 控制。交互指针归一化到实际画布。宽高比变化时圆仍应为圆。模型纹理使用原 UV 或明确给出的物理尺度，勿混入屏幕坐标。
- 颜色仅做一次输出转换。模板色值为直接输出的 sRGB 数字。换成线性光照计算时在片元末端采用对应 Three.js 输出色彩转换。用 fwidth 估算细线的像素宽度，测试缩小、窄屏和高像素比。
- 动态视觉默认先显示可读静帧，保留暂停与复位。导出视频时把时间改成帧号与帧率的函数。做无缝循环时让每个时间项在周期两端相等，检查首帧、末帧及衔接。
- 三维模型、着色器和渲染器用同一版本。离线包中保留许可。内置精简库只包含当前所需导出，扩展 API 时从同版 three 重新打包，省去运行期 CDN。参考 [GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html)、[ShaderMaterial](https://threejs.org/docs/pages/ShaderMaterial.html) 和 [OrbitControls](https://threejs.org/docs/pages/OrbitControls.html)。
