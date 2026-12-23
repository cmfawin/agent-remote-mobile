// 用系统自带的能力生成配对二维码：从标准输入读网址，向标准输出写 PNG。不需要安装开发者工具。
ObjC.import('AppKit');ObjC.import('CoreImage')
function run(){
 const input=$.NSString.alloc.initWithDataEncoding($.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile,$.NSUTF8StringEncoding).js.trim()
 if(!input)throw Error('没有内容')
 const filter=$.CIFilter.filterWithName('CIQRCodeGenerator')
 filter.setValueForKey($(input).dataUsingEncoding($.NSUTF8StringEncoding),'inputMessage')
 const big=filter.outputImage.imageByApplyingTransform($.CGAffineTransformMakeScale(7,7))
 const rep=$.NSBitmapImageRep.alloc.initWithCIImage(big)
 const png=rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG,$.NSDictionary.dictionary)
 $.NSFileHandle.fileHandleWithStandardOutput.writeData(png)
}
