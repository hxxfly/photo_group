#import <Foundation/Foundation.h>
#import <ImageIO/ImageIO.h>
#include <stdlib.h>
#include <string.h>

bool create_thumbnail(const char *path, unsigned char **output, size_t *length) {
  @autoreleasepool {
    NSString *filename = [NSString stringWithUTF8String:path];
    if (!filename) return false;
    NSURL *url = [NSURL fileURLWithPath:filename];
    CGImageSourceRef source = CGImageSourceCreateWithURL((__bridge CFURLRef)url, NULL);
    if (!source) return false;
    NSDictionary *options = @{(__bridge NSString *)kCGImageSourceCreateThumbnailFromImageAlways:@YES,
                              (__bridge NSString *)kCGImageSourceCreateThumbnailWithTransform:@YES,
                              (__bridge NSString *)kCGImageSourceThumbnailMaxPixelSize:@256,
                              (__bridge NSString *)kCGImageSourceShouldCacheImmediately:@YES};
    CGImageRef image = CGImageSourceCreateThumbnailAtIndex(source, 0, (__bridge CFDictionaryRef)options);
    CFRelease(source);
    if (!image) return false;
    NSMutableData *data = [NSMutableData data];
    CGImageDestinationRef dest = CGImageDestinationCreateWithData((__bridge CFMutableDataRef)data, CFSTR("public.jpeg"), 1, NULL);
    if (!dest) { CGImageRelease(image); return false; }
    NSDictionary *encoding = @{(__bridge NSString *)kCGImageDestinationLossyCompressionQuality:@0.8};
    CGImageDestinationAddImage(dest, image, (__bridge CFDictionaryRef)encoding);
    bool ok = CGImageDestinationFinalize(dest);
    CFRelease(dest); CGImageRelease(image);
    if (!ok || data.length == 0) return false;
    *output = malloc(data.length);
    if (!*output) return false;
    *length = data.length;
    memcpy(*output, data.bytes, data.length);
    return true;
  }
}
