use serde::{Serialize, Deserialize};
use std::{collections::BTreeMap, fs, io, path::{Path, PathBuf}};
#[derive(Debug, Serialize, Deserialize)]
pub struct Photo { pub name: String, pub jpg: Vec<PathBuf>, pub raw: Vec<PathBuf> }
// 扫描识别与解码能力分开：随 rawler 升级自动继承其 RAW 扩展名；补充常见静态相机 RAW 扩展名。
// 新增格式时同步维护回归测试和 README；被识别只表示可分类/复制，不保证解码或预览。
const ADDITIONAL_RAW_EXTENSIONS: &[&str] = &[
    "bay", "bmq", "cap", "cs1", "dc2", "drf", "eip", "gpr", "k25", "kc2", "mdc", "mfw",
    "ptx", "pxn", "rdc", "rw1", "rwz", "sr2", "srf", "sti",
];
fn is_raw_extension(ext: &str) -> bool {
    // CRM 是 RAW 视频，不作为单张照片导入。
    rawler::decoders::supported_extensions().iter().any(|format| *format != "CRM" && format.eq_ignore_ascii_case(ext))
        || ADDITIONAL_RAW_EXTENSIONS.iter().any(|format| format.eq_ignore_ascii_case(ext))
}
pub fn scan(dir: &Path) -> io::Result<Vec<Photo>> { scan_with_options(dir, false) }
fn is_hidden_entry(entry: &fs::DirEntry) -> io::Result<bool> {
    if entry.file_name().to_string_lossy().starts_with('.') { return Ok(true); }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::fs::MetadataExt;
        if entry.metadata()?.file_attributes() & 0x2 != 0 { return Ok(true); }
    }
    #[cfg(target_os = "macos")]
    {
        use std::os::macos::fs::MetadataExt;
        if entry.metadata()?.st_flags() & 0x8000 != 0 { return Ok(true); }
    }
    Ok(false)
}
pub fn scan_with_options(dir: &Path, recursive: bool) -> io::Result<Vec<Photo>> {
    let mut groups: BTreeMap<(PathBuf, String), Photo> = BTreeMap::new();
    let mut pending = vec![dir.to_path_buf()];
    while let Some(folder) = pending.pop() {
        for entry in fs::read_dir(&folder)? {
            let entry = entry?;
            if is_hidden_entry(&entry)? { continue; }
            let file_type = entry.file_type()?;
            if file_type.is_dir() { if recursive { pending.push(entry.path()); } continue; }
            if !file_type.is_file() { continue; }
            let path = entry.path();
            let Some(ext) = path.extension().and_then(|s| s.to_str()).map(str::to_ascii_lowercase) else { continue };
            let is_jpg = matches!(ext.as_str(), "jpg" | "jpeg");
            let is_raw = is_raw_extension(&ext);
            if !is_jpg && !is_raw { continue; }
            let Some(name) = path.file_stem().and_then(|s| s.to_str()) else { continue };
            let key = (folder.clone(), name.to_lowercase());
            let photo = groups.entry(key).or_insert_with(|| Photo { name: name.into(), jpg: vec![], raw: vec![] });
            if is_jpg { photo.jpg.push(path); } else { photo.raw.push(path); }
        }
    }
    for photo in groups.values_mut() { photo.jpg.sort(); photo.raw.sort(); }
    Ok(groups.into_values().collect())
}
#[derive(Debug, Deserialize)]
pub struct CategoryTarget { pub name: String, pub needs_raw: bool }
fn valid_category_name(name: &str) -> bool {
    if name.is_empty() || name.trim() != name || name.ends_with('.') || name.chars().any(|c| c.is_control() || "<>:\"/\\|?*".contains(c)) { return false; }
    let base = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    if matches!(base.as_str(), "CON"|"PRN"|"AUX"|"NUL") { return false; }
    if (base.starts_with("COM") || base.starts_with("LPT")) && base.len()==4 && matches!(base.as_bytes()[3], b'1'..=b'9') { return false; }
    true
}
fn ensure_directory(path: &Path) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_dir() => Ok(()),
        Ok(_) => Err(io::Error::new(io::ErrorKind::AlreadyExists, format!("目标不是普通目录: {}",path.display()))),
        Err(e) if e.kind()==io::ErrorKind::NotFound => fs::create_dir(path),
        Err(e) => Err(e),
    }
}
pub fn prepare_targets(root: &Path, targets: &[CategoryTarget]) -> io::Result<Vec<PathBuf>> {
    if !root.is_dir() { return Err(io::Error::new(io::ErrorKind::NotFound, "所选总目录不存在")); }
    let mut names = std::collections::HashSet::new();
    for target in targets {
        if !valid_category_name(&target.name) || !names.insert(target.name.to_lowercase()) {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, format!("分类名称无效或重复: {}",target.name)));
        }
    }
    let mut paths=Vec::with_capacity(targets.len());
    for target in targets {
        let directory=root.join(&target.name);ensure_directory(&directory)?;
        if target.needs_raw { ensure_directory(&directory.join("RAW"))?; }
        paths.push(directory);
    }
    Ok(paths)
}
#[derive(Default, Debug, Serialize)]
pub struct CopyResult { pub copied: usize, pub skipped: usize, pub errors: Vec<String> }
pub fn preflight(photo: &Photo, target: &Path) -> io::Result<()> {
    if !target.is_dir() { return Err(io::Error::new(io::ErrorKind::NotFound, "分类目录不存在")); }
    if !photo.raw.is_empty() && !target.join("RAW").is_dir() { return Err(io::Error::new(io::ErrorKind::NotFound, "缺少 RAW 子目录")); }
    Ok(())
}
pub fn copy_photo(photo: &Photo, target: &Path) -> io::Result<CopyResult> {
    preflight(photo, target)?;
    if !target.is_dir() { return Err(io::Error::new(io::ErrorKind::NotFound, "分类目录不存在")); }
    let raw_target = target.join("RAW");
    if !photo.raw.is_empty() && !raw_target.is_dir() { return Err(io::Error::new(io::ErrorKind::NotFound, "缺少 RAW 子目录")); }
    let mut result = CopyResult::default();
    for (src, folder) in photo.jpg.iter().map(|p| (p, target)).chain(photo.raw.iter().map(|p| (p, raw_target.as_path()))) {
        let Some(name) = src.file_name() else { continue };
        let dest = folder.join(name);
        let outcome = (|| -> io::Result<()> {
            let mut input = fs::File::open(src)?;
            let mut output = fs::OpenOptions::new().write(true).create_new(true).open(&dest)?;
            if let Err(e) = io::copy(&mut input, &mut output).and_then(|_| output.sync_all()) {
                drop(output); let _ = fs::remove_file(&dest); return Err(e);
            }
            Ok(())
        })();
        match outcome { Ok(()) => result.copied += 1, Err(e) if e.kind() == io::ErrorKind::AlreadyExists => result.skipped += 1, Err(e) => result.errors.push(format!("{}: {}", src.display(), e)) }
    }
    Ok(result)
}
#[derive(Default, Debug, Serialize)]
pub struct MoveResult { pub copied: usize, pub skipped: usize, pub removed: Vec<PathBuf>, pub errors: Vec<String> }
fn same_file_state(before: &fs::Metadata, after: &fs::Metadata) -> bool {
    if !after.file_type().is_file() || before.len()!=after.len() || before.modified().ok()!=after.modified().ok() { return false; }
    #[cfg(unix)] { use std::os::unix::fs::MetadataExt; if before.dev()!=after.dev() || before.ino()!=after.ino() { return false; } }
    true
}
fn files_equal(source: &Path, target: &Path) -> io::Result<bool> {
    use std::io::{BufReader, Read};
    let mut a=BufReader::new(fs::File::open(source)?);let mut b=BufReader::new(fs::File::open(target)?);
    let len=a.get_ref().metadata()?.len();if len!=b.get_ref().metadata()?.len(){return Ok(false)}
    let mut remaining=len;let mut x=vec![0u8;128*1024];let mut y=vec![0u8;128*1024];
    while remaining>0 {let count=remaining.min(x.len() as u64) as usize;a.read_exact(&mut x[..count])?;b.read_exact(&mut y[..count])?;if x[..count]!=y[..count]{return Ok(false)}remaining-=count as u64;}
    Ok(true)
}
pub fn move_photo(photo: &Photo, targets: &[PathBuf]) -> io::Result<MoveResult> {
    if targets.is_empty() { return Err(io::Error::new(io::ErrorKind::InvalidInput,"没有目标分类")); }
    for target in targets { preflight(photo,target)?; }
    let files:Vec<(&PathBuf,bool)>=photo.jpg.iter().map(|path|(path,false)).chain(photo.raw.iter().map(|path|(path,true))).collect();
    if files.is_empty() { return Err(io::Error::new(io::ErrorKind::InvalidInput,"照片组中没有文件")); }
    let mut originals=Vec::with_capacity(files.len());
    for (path,_) in &files {
        let metadata=fs::symlink_metadata(path)?;
        if !metadata.file_type().is_file() {return Err(io::Error::new(io::ErrorKind::InvalidInput,format!("源文件不是普通文件: {}",path.display())))}
        metadata.modified()?;originals.push(metadata);
    }
    let mut result=MoveResult::default();
    for target in targets {
        match copy_photo(photo,target) {
            Ok(copy)=>{result.copied+=copy.copied;result.skipped+=copy.skipped;result.errors.extend(copy.errors);}
            Err(error)=>result.errors.push(format!("{}: {}",target.display(),error)),
        }
    }
    if result.skipped>0||!result.errors.is_empty(){result.errors.push("存在同名文件或复制失败，本组源文件全部保留".into());return Ok(result)}
    for ((path,is_raw),before) in files.iter().zip(&originals) {
        let current=match fs::symlink_metadata(path){Ok(v)=>v,Err(e)=>{result.errors.push(format!("{}: {}",path.display(),e));return Ok(result)}};
        if !same_file_state(before,&current){result.errors.push(format!("源文件已变化，保留本组源文件: {}",path.display()));return Ok(result)}
        for target in targets {
            let destination=if *is_raw {target.join("RAW").join(path.file_name().unwrap())}else{target.join(path.file_name().unwrap())};
            match files_equal(path,&destination){Ok(true)=>{},Ok(false)=>{result.errors.push(format!("复制校验不一致，保留本组源文件: {}",path.display()));return Ok(result)},Err(e)=>{result.errors.push(format!("复制校验失败，保留本组源文件 {}: {}",path.display(),e));return Ok(result)}}
        }
    }
    for ((path,_),before) in files.iter().zip(&originals) {
        match fs::symlink_metadata(path) {
            Ok(current) if same_file_state(before,&current)=>match fs::remove_file(path){Ok(())=>result.removed.push((*path).clone()),Err(e)=>result.errors.push(format!("无法移除源文件 {}: {}",path.display(),e))},
            Ok(_)=>result.errors.push(format!("源文件已变化，未移除: {}",path.display())),
            Err(e)=>result.errors.push(format!("无法检查源文件 {}: {}",path.display(),e)),
        }
    }
    Ok(result)
}
pub fn thumbnail_preview(path: &Path) -> Result<String, String> {
    use base64::Engine;
    let bytes = match system_thumbnail(path) {
        Ok(bytes) => bytes,
        Err(system_error) => {
            let is_raw = path.extension().and_then(|value| value.to_str()).is_some_and(is_raw_extension);
            if !is_raw { return Err(system_error); }
            embedded_raw_thumbnail(path).map_err(|error|format!("{system_error}；内嵌预览：{error}"))?
        }
    };
    Ok(format!("data:image/jpeg;base64,{}",base64::engine::general_purpose::STANDARD.encode(bytes)))
}
fn system_thumbnail(path: &Path) -> Result<Vec<u8>, String> {
    #[cfg(target_os = "macos")]
    {
        use std::ffi::CString;
        use std::os::unix::ffi::OsStrExt;
        unsafe extern "C" { fn create_thumbnail(path: *const std::ffi::c_char, output: *mut *mut u8, length: *mut usize) -> bool; fn free(ptr: *mut std::ffi::c_void); }
        let name = CString::new(path.as_os_str().as_bytes()).map_err(|e| e.to_string())?;
        let mut output = std::ptr::null_mut(); let mut length = 0;
        if !unsafe { create_thumbnail(name.as_ptr(), &mut output, &mut length) } { return Err("无法读取缩略图".into()); }
        let bytes = unsafe { std::slice::from_raw_parts(output, length).to_vec() };
        unsafe { free(output.cast()); } Ok(bytes)
    }
    #[cfg(not(target_os = "macos"))]
    {
        use image::ImageDecoder;
        let mut decoder = image::ImageReader::open(path).map_err(|e|e.to_string())?.with_guessed_format().map_err(|e|e.to_string())?.into_decoder().map_err(|e|e.to_string())?;
        let orientation = decoder.orientation().map_err(|e|e.to_string())?;
        let mut image = image::DynamicImage::from_decoder(decoder).map_err(|e|e.to_string())?;
        image.apply_orientation(orientation);
        let image = image.thumbnail(256,256);
        let mut output = std::io::Cursor::new(Vec::new());
        image.write_to(&mut output, image::ImageFormat::Jpeg).map_err(|e|e.to_string())?;
        Ok(output.into_inner())
    }
}
// 只利用已内嵌的预览；没有预览时不对整张 RAW 做高开销解码。
fn embedded_raw_thumbnail(path: &Path) -> Result<Vec<u8>, String> {
    use image::ImageDecoder;
    let source=rawler::rawsource::RawSource::new(path).map_err(|error|error.to_string())?;
    let root_orientation=raw_orientation(&source);
    let embedded=if path.extension().is_some_and(|ext|ext.eq_ignore_ascii_case("nef")) {
        embedded_nef_jpeg(&source).map(|jpeg|(jpeg.to_vec(),root_orientation))
    }else{None}.or_else(||root_tiff_preview(&source));
    let (jpeg,orientation)=embedded.ok_or_else(||"未找到可读取的内嵌预览".to_string())?;
    let jpeg=jpeg_with_orientation(&jpeg,orientation).unwrap_or(jpeg);
    let mut decoder=image::codecs::jpeg::JpegDecoder::new(std::io::Cursor::new(jpeg)).map_err(|error|error.to_string())?;
    let orientation=decoder.orientation().map_err(|error|error.to_string())?;
    let mut image=image::DynamicImage::from_decoder(decoder).map_err(|error|error.to_string())?;
    image.apply_orientation(orientation);
    let image=if image.width()>256||image.height()>256 {image.thumbnail(256,256)} else {image};
    let mut output=std::io::Cursor::new(Vec::new());
    image.write_to(&mut output,image::ImageFormat::Jpeg).map_err(|error|error.to_string())?;
    Ok(output.into_inner())
}
fn embedded_nef_jpeg(source: &rawler::rawsource::RawSource) -> Option<&[u8]> {
    use rawler::{formats::tiff::{GenericTiffReader, reader::TiffReader}, tags::ExifTag};
    let reader = GenericTiffReader::new_with_buffer(source.buf(), 0, 0, None).ok()?;
    let mut candidates = reader.find_ifds_with_filter(|ifd| ifd.get_new_sub_file_type() == Some(1)
        && ifd.get_entry(ExifTag::JPEGInterchangeFormat).is_some()
        && ifd.get_entry(ExifTag::JPEGInterchangeFormatLength).is_some());
    candidates.sort_by_key(|ifd| ifd.get_entry(ExifTag::JPEGInterchangeFormatLength).map(|entry|entry.force_u32(0)).unwrap_or(0));
    for ifd in candidates.into_iter().rev() {
        let offset = ifd.get_entry(ExifTag::JPEGInterchangeFormat)?.force_u32(0) as u64;
        let length = ifd.get_entry(ExifTag::JPEGInterchangeFormatLength)?.force_u32(0) as u64;
        if let Ok(jpeg) = source.subview(offset, length) {
            if jpeg.starts_with(&[0xff, 0xd8, 0xff]) && jpeg.ends_with(&[0xff, 0xd9]) { return Some(jpeg); }
        }
    }
    None
}
// TIFF 预览中常见的方向标签可复用到 JPEG，不修改源 RAW 文件。
fn jpeg_with_orientation(jpeg: &[u8], orientation: Option<u8>) -> Option<Vec<u8>> {
    let orientation=match orientation {Some(value @ 1..=8)=>value,_=>return Some(jpeg.to_vec())};
    if !jpeg.starts_with(&[0xff,0xd8]) { return None; }
    let mut result=vec![0xff,0xd8,0xff,0xe1,0x00,0x22];
    result.extend_from_slice(b"Exif\0\0II\x2a\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0");
    result.extend_from_slice(&[orientation,0,0,0,0,0,0,0]);
    let mut pos=2;
    while pos<jpeg.len(){
        let start=pos;if jpeg[pos]!=0xff{return None}
        while pos<jpeg.len()&&jpeg[pos]==0xff{pos+=1}
        if pos>=jpeg.len(){return None}let marker=jpeg[pos];pos+=1;
        if marker==0xda||marker==0xd9{result.extend_from_slice(&jpeg[start..]);return Some(result)}
        if marker==0x01||(0xd0..=0xd7).contains(&marker){result.extend_from_slice(&jpeg[start..pos]);continue}
        if pos+2>jpeg.len(){return None}let size=u16::from_be_bytes([jpeg[pos],jpeg[pos+1]]) as usize;
        if size<2||pos.checked_add(size)? > jpeg.len(){return None}let end=pos+size;
        if !(marker==0xe1&&jpeg[pos+2..end].starts_with(b"Exif\0\0")){result.extend_from_slice(&jpeg[start..end]);}
        pos=end;
    }
    None
}
fn root_tiff_preview(source: &rawler::rawsource::RawSource) -> Option<(Vec<u8>,Option<u8>)> {
    use rawler::{formats::tiff::{GenericTiffReader, reader::TiffReader},tags::{ExifTag,TiffCommonTag}};
    let bytes=source.buf();
    if !(bytes.starts_with(b"II*\0")||bytes.starts_with(b"MM\0*")){return None}
    let reader=GenericTiffReader::new_with_buffer(bytes,0,0,None).ok()?;
    let root=reader.root_ifd();let get=|tag|root.get_entry(tag).filter(|entry|entry.count()>0).map(|entry|entry.force_u32(0));
    let orientation=get(TiffCommonTag::Orientation).and_then(|value|u8::try_from(value).ok()).filter(|value|(1..=8).contains(value));
    if !root.contains_singlestrip_image() || !root.get_entry(TiffCommonTag::StripByteCounts).is_some_and(|entry|entry.count()==1){return None}
    let width=get(TiffCommonTag::ImageWidth)?;let height=get(TiffCommonTag::ImageLength)?;
    if width==0||height==0{return None}
    let compression=get(TiffCommonTag::Compression)?;
    let strip=root.singlestrip_data_rawsource(source).ok()?;
    if (compression==6||compression==7)&&strip.starts_with(&[0xff,0xd8,0xff]) {
        // 不把压缩的 CFA 传感器数据误判成 RGB 预览。
        if get(TiffCommonTag::SamplesPerPixel)!=Some(3) || !matches!(get(TiffCommonTag::PhotometricInt),Some(2)|Some(6)) || get(TiffCommonTag::BitsPerSample)!=Some(8){return None}
        use image::ImageDecoder;
        let decoder=image::codecs::jpeg::JpegDecoder::new(std::io::Cursor::new(strip)).ok()?;
        let (w,h)=decoder.dimensions();if w==0||h==0{return None}
        return Some((strip.to_vec(),orientation));
    }
    if compression!=1||get(TiffCommonTag::SamplesPerPixel)!=Some(3)||get(TiffCommonTag::PhotometricInt)!=Some(2){return None}
    let bits=root.get_entry(TiffCommonTag::BitsPerSample)?;
    if bits.count()==0||(0..bits.count()).any(|index|bits.force_u32(index as usize)!=8){return None}
    if root.get_entry(ExifTag::PlanarConfiguration).is_some_and(|entry|entry.force_u32(0)!=1){return None}
    let pixels=(width as usize).checked_mul(height as usize)?;
    if pixels>16_000_000||pixels.checked_mul(3)?!=strip.len(){return None}
    use image::ImageEncoder;
    let mut jpeg=Vec::new();image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg,85)
        .write_image(strip,width,height,image::ExtendedColorType::Rgb8).ok()?;
    Some((jpeg,orientation))
}
fn raw_orientation(source: &rawler::rawsource::RawSource) -> Option<u8> {
    use rawler::{formats::tiff::{GenericTiffReader,reader::TiffReader},tags::TiffCommonTag};
    let bytes=source.buf();if !(bytes.starts_with(b"II*\0")||bytes.starts_with(b"MM\0*")){return None}
    let tiff=GenericTiffReader::new_with_buffer(bytes,0,0,None).ok()?;
    let value=tiff.root_ifd().get_entry(TiffCommonTag::Orientation)?.force_u32(0);
    u8::try_from(value).ok().filter(|value|(1..=8).contains(value))
}
pub fn raw_preview(path: &Path) -> Result<String, String> {
    use base64::Engine;
    use rawler::{rawsource::RawSource, decoders::RawDecodeParams};
    let source = RawSource::new(path).map_err(|e| e.to_string())?;
    let orientation=raw_orientation(&source);
    if path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("nef")) {
        if let Some(jpeg) = embedded_nef_jpeg(&source) {
            let data=jpeg_with_orientation(jpeg,orientation).unwrap_or_else(||jpeg.to_vec());
            return Ok(format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(data)));
        }
    }
    if let Some((jpeg,orientation))=root_tiff_preview(&source) {
        let data=jpeg_with_orientation(&jpeg,orientation).unwrap_or(jpeg);
        return Ok(format!("data:image/jpeg;base64,{}",base64::engine::general_purpose::STANDARD.encode(data)));
    }
    let decoder = rawler::get_decoder(&source).map_err(|e| e.to_string())?;
    let params = RawDecodeParams::default();
    let orientation=orientation.or_else(||decoder.raw_metadata(&source,&params).ok().and_then(|meta|meta.exif.orientation).and_then(|value|u8::try_from(value).ok()).filter(|value|(1..=8).contains(value)));
    let image = match decoder.preview_image(&source, &params) {
        Ok(Some(image)) => image,
        _ => {
            let raw = rawler::decode(&source, &params).map_err(|e| e.to_string())?;
            rawler::imgop::develop::RawDevelop::default().develop_intermediate(&raw)
                .map_err(|e| e.to_string())?.to_dynamic_image()
                .ok_or_else(|| "无法生成 RAW 预览".to_string())?
        }
    };
    let mut buffer = std::io::Cursor::new(Vec::new());
    image.write_to(&mut buffer, image::ImageFormat::Jpeg).map_err(|e| e.to_string())?;
    let jpeg=buffer.into_inner();let data=jpeg_with_orientation(&jpeg,orientation).unwrap_or(jpeg);
    Ok(format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(data)))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scan_skips_hidden_entries_even_when_recursive() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join(".hidden")).unwrap();
        fs::create_dir_all(dir.path().join("visible")).unwrap();
        for name in ["photo.NEF", "photo.jpg", "._photo.NEF", ".secret.jpg", ".hidden/nested.NEF", "visible/nested.jpg", "visible/._nested.jpg"] {
            fs::write(dir.path().join(name), b"data").unwrap();
        }
        for recursive in [false, true] {
            let photos = scan_with_options(dir.path(), recursive).unwrap();
            assert_eq!(photos.len(), if recursive { 2 } else { 1 });
            let photo = photos.iter().find(|photo| photo.name == "photo").unwrap();
            assert_eq!((photo.jpg.len(), photo.raw.len()), (1, 1));
            assert!(photos.iter().all(|photo| !photo.name.starts_with('.')));
        }
    }
    #[test]
    fn groups_jpg_and_raw_without_descending() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["旅行.JPG", "旅行.ARW", "旅行.DNG", "only.NEF"] { std::fs::write(dir.path().join(name), b"data").unwrap(); }
        std::fs::create_dir(dir.path().join("nested")).unwrap();
        std::fs::write(dir.path().join("nested/hidden.jpg"), b"x").unwrap();
        let groups = scan(dir.path()).unwrap();
        assert_eq!(groups.len(), 2);
        let pair = groups.iter().find(|g| g.name == "旅行").unwrap();
        assert_eq!(pair.jpg.len(), 1);
        assert_eq!(pair.raw.len(), 2);
    }
    #[test]
    fn copy_skips_existing_and_requires_raw_directory() {
        let src = tempfile::tempdir().unwrap();
        let dst = tempfile::tempdir().unwrap();
        std::fs::write(src.path().join("a.jpg"), b"new").unwrap();
        std::fs::write(src.path().join("a.arw"), b"raw").unwrap();
        std::fs::write(dst.path().join("a.jpg"), b"old").unwrap();
        let group = scan(src.path()).unwrap().remove(0);
        assert!(copy_photo(&group, dst.path()).is_err());
        std::fs::create_dir(dst.path().join("RAW")).unwrap();
        let result = copy_photo(&group, dst.path()).unwrap();
        assert_eq!(result.skipped, 1);
        assert_eq!(result.copied, 1);
        assert_eq!(std::fs::read(dst.path().join("a.jpg")).unwrap(), b"old");
        assert_eq!(std::fs::read(dst.path().join("RAW/a.arw")).unwrap(), b"raw");
    }

    #[test]
    fn preflight_checks_all_targets_before_copying() {
        let src = tempfile::tempdir().unwrap();
        let target = tempfile::tempdir().unwrap();
        std::fs::write(src.path().join("a.arw"), b"raw").unwrap();
        let photo = scan(src.path()).unwrap().remove(0);
        assert!(preflight(&photo, target.path()).is_err());
        assert!(!target.path().join("a.arw").exists());
    }

    #[test]
    fn invalid_raw_reports_preview_error() {
        let src = tempfile::tempdir().unwrap();
        let path = src.path().join("bad.arw");
        std::fs::write(&path, b"not a raw image").unwrap();
        assert!(raw_preview(&path).is_err());
    }

    #[test]
    fn recursive_scan_keeps_same_named_photos_in_different_directories_separate() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("a/deep")).unwrap();
        std::fs::create_dir(dir.path().join("b")).unwrap();
        for file in ["a/same.jpg", "a/same.arw", "b/same.jpg", "a/deep/other.jpg"] {
            std::fs::write(dir.path().join(file), b"x").unwrap();
        }
        assert_eq!(scan_with_options(dir.path(), false).unwrap().len(), 0);
        let groups = scan_with_options(dir.path(), true).unwrap();
        assert_eq!(groups.len(), 3);
        assert_eq!(groups.iter().filter(|p| p.name == "same").count(), 2);
        assert!(groups.iter().any(|p| p.name == "same" && p.jpg.len() == 1 && p.raw.len() == 1));
    }

    #[test]
    fn raw_preview_uses_embedded_jpeg_without_reencoding() {
        use image::ImageEncoder;
        let mut jpeg=Vec::new();
        image::codecs::jpeg::JpegEncoder::new(&mut jpeg).write_image(&[255, 0, 0], 1, 1, image::ExtendedColorType::Rgb8).unwrap();
        let mut tiff=vec![b'I',b'I',42,0,8,0,0,0,3,0];
        fn entry(buf:&mut Vec<u8>,tag:u16,value:u32){buf.extend_from_slice(&tag.to_le_bytes());buf.extend_from_slice(&4u16.to_le_bytes());buf.extend_from_slice(&1u32.to_le_bytes());buf.extend_from_slice(&value.to_le_bytes())}
        entry(&mut tiff,254,1);entry(&mut tiff,513,50);entry(&mut tiff,514,jpeg.len() as u32);tiff.extend_from_slice(&0u32.to_le_bytes());tiff.extend_from_slice(&jpeg);
        let dir=tempfile::tempdir().unwrap();let path=dir.path().join("image.nef");std::fs::write(&path,&tiff).unwrap();
        use base64::Engine; let result=raw_preview(&path).unwrap();
        let bytes=base64::engine::general_purpose::STANDARD.decode(result.strip_prefix("data:image/jpeg;base64,").unwrap()).unwrap();
        assert_eq!(bytes,jpeg);
    }

    #[test]
    fn thumbnail_is_small_jpeg_and_rejects_invalid_input() {
        use image::ImageEncoder;
        let dir=tempfile::tempdir().unwrap();let path=dir.path().join("image.jpg");let mut jpg=Vec::new();
        image::codecs::jpeg::JpegEncoder::new(&mut jpg).write_image(&vec![120;1200*800*3],1200,800,image::ExtendedColorType::Rgb8).unwrap();
        std::fs::write(&path,jpg).unwrap();let result=thumbnail_preview(&path).unwrap();
        use base64::Engine;let bytes=base64::engine::general_purpose::STANDARD.decode(result.strip_prefix("data:image/jpeg;base64,").unwrap()).unwrap();
        let image=image::load_from_memory(&bytes).unwrap();assert!(image.width()<=256&&image.height()<=256);
        std::fs::write(&path,b"bad").unwrap();assert!(thumbnail_preview(&path).is_err());
    }

    #[test]
    fn creates_category_and_raw_directories_under_selected_root() {
        let dir=tempfile::tempdir().unwrap();
        let targets=prepare_targets(dir.path(), &[CategoryTarget{name:"风景".into(),needs_raw:true},CategoryTarget{name:"人像".into(),needs_raw:false}]).unwrap();
        assert_eq!(targets,vec![dir.path().join("风景"),dir.path().join("人像")]);
        assert!(dir.path().join("风景/RAW").is_dir());assert!(!dir.path().join("人像/RAW").exists());
    }
    #[test]
    fn rejects_unsafe_or_duplicate_category_names_before_creating_directories() {
        let dir=tempfile::tempdir().unwrap();
        for bad in ["..", "../escape", "CON", "bad:name", "end."] {
            assert!(prepare_targets(dir.path(), &[CategoryTarget{name:"安全".into(),needs_raw:false},CategoryTarget{name:bad.into(),needs_raw:false}]).is_err());
            assert!(!dir.path().join("安全").exists());
        }
        assert!(prepare_targets(dir.path(), &[CategoryTarget{name:"ABC".into(),needs_raw:false},CategoryTarget{name:"abc".into(),needs_raw:false}]).is_err());
    }

    #[test]
    fn named_targets_copy_jpg_and_raw_to_each_selected_category() {
        let source=tempfile::tempdir().unwrap();let root=tempfile::tempdir().unwrap();
        fs::write(source.path().join("photo.jpg"),b"jpg").unwrap();fs::write(source.path().join("photo.nef"),b"raw").unwrap();
        let photo=scan(source.path()).unwrap().remove(0);
        let destinations=prepare_targets(root.path(),&[CategoryTarget{name:"人像".into(),needs_raw:true},CategoryTarget{name:"旅行".into(),needs_raw:true}]).unwrap();
        for dir in destinations {let result=copy_photo(&photo,&dir).unwrap();assert_eq!(result.copied,2);assert_eq!(fs::read(dir.join("photo.jpg")).unwrap(),b"jpg");assert_eq!(fs::read(dir.join("RAW/photo.nef")).unwrap(),b"raw");}
        assert!(source.path().join("photo.jpg").exists());assert!(source.path().join("photo.nef").exists());
    }
    #[cfg(unix)]
    #[test]
    fn refuses_symlink_as_category_directory() {
        let root=tempfile::tempdir().unwrap();let elsewhere=tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(elsewhere.path(),root.path().join("人像")).unwrap();
        assert!(prepare_targets(root.path(),&[CategoryTarget{name:"人像".into(),needs_raw:true}]).is_err());
        assert!(!elsewhere.path().join("RAW").exists());
    }

    #[test]
    fn move_copies_to_all_categories_before_removing_jpg_and_raw() {
        let source=tempfile::tempdir().unwrap();let root=tempfile::tempdir().unwrap();
        fs::write(source.path().join("a.jpg"),b"jpg").unwrap();fs::write(source.path().join("a.nef"),b"raw").unwrap();
        let photo=scan(source.path()).unwrap().remove(0);
        let destinations=prepare_targets(root.path(),&[CategoryTarget{name:"人像".into(),needs_raw:true},CategoryTarget{name:"风景".into(),needs_raw:true}]).unwrap();
        let result=move_photo(&photo,&destinations).unwrap();
        assert_eq!(result.copied,4);assert_eq!(result.removed.len(),2);assert!(result.errors.is_empty());
        assert!(!source.path().join("a.jpg").exists());assert!(!source.path().join("a.nef").exists());
        for path in destinations {assert_eq!(fs::read(path.join("a.jpg")).unwrap(),b"jpg");assert_eq!(fs::read(path.join("RAW/a.nef")).unwrap(),b"raw");}
    }
    #[test]
    fn move_keeps_entire_source_group_when_any_destination_has_conflict() {
        let source=tempfile::tempdir().unwrap();let root=tempfile::tempdir().unwrap();
        fs::write(source.path().join("a.jpg"),b"original").unwrap();fs::write(source.path().join("a.nef"),b"raw").unwrap();
        let photo=scan(source.path()).unwrap().remove(0);let destinations=prepare_targets(root.path(),&[CategoryTarget{name:"风景".into(),needs_raw:true}]).unwrap();
        fs::write(destinations[0].join("a.jpg"),b"existing").unwrap();
        let result=move_photo(&photo,&destinations).unwrap();assert_eq!(result.skipped,1);assert!(result.removed.is_empty());
        assert_eq!(fs::read(source.path().join("a.jpg")).unwrap(),b"original");assert!(source.path().join("a.nef").exists());
        assert_eq!(fs::read(destinations[0].join("a.jpg")).unwrap(),b"existing");
    }
    #[test]
    fn move_never_removes_sources_when_a_target_is_invalid() {
        let source=tempfile::tempdir().unwrap();let root=tempfile::tempdir().unwrap();fs::write(source.path().join("a.jpg"),b"x").unwrap();
        let photo=scan(source.path()).unwrap().remove(0);assert!(move_photo(&photo,&[root.path().join("missing")]).is_err());assert!(source.path().join("a.jpg").exists());
    }

    #[test]
    fn conflict_in_one_of_multiple_categories_retains_source() {
        let source=tempfile::tempdir().unwrap();let root=tempfile::tempdir().unwrap();
        fs::write(source.path().join("a.jpg"),b"original").unwrap();let photo=scan(source.path()).unwrap().remove(0);
        let targets=prepare_targets(root.path(),&[CategoryTarget{name:"一".into(),needs_raw:false},CategoryTarget{name:"二".into(),needs_raw:false}]).unwrap();
        fs::write(targets[1].join("a.jpg"),b"different").unwrap();
        let result=move_photo(&photo,&targets).unwrap();assert_eq!(result.copied,1);assert_eq!(result.skipped,1);assert!(result.removed.is_empty());
        assert_eq!(fs::read(source.path().join("a.jpg")).unwrap(),b"original");assert_eq!(fs::read(targets[0].join("a.jpg")).unwrap(),b"original");
        assert_eq!(fs::read(targets[1].join("a.jpg")).unwrap(),b"different");
    }
    #[test]
    fn verifies_file_contents_not_only_length() {
        let dir=tempfile::tempdir().unwrap();let a=dir.path().join("a");let b=dir.path().join("b");
        fs::write(&a,b"ab").unwrap();fs::write(&b,b"ac").unwrap();assert!(!files_equal(&a,&b).unwrap());
        fs::write(&b,b"ab").unwrap();assert!(files_equal(&a,&b).unwrap());
    }
    #[cfg(unix)]
    #[test]
    fn move_refuses_a_symlink_as_a_source() {
        let source=tempfile::tempdir().unwrap();let root=tempfile::tempdir().unwrap();let real=source.path().join("real");fs::write(&real,b"source").unwrap();
        let link=source.path().join("a.jpg");std::os::unix::fs::symlink(&real,&link).unwrap();
        let photo=Photo{name:"a".into(),jpg:vec![link.clone()],raw:vec![]};
        assert!(move_photo(&photo,&[root.path().to_path_buf()]).is_err());assert!(link.exists());assert_eq!(fs::read(real).unwrap(),b"source");
    }

    #[test]
    fn scans_phase_one_hasselblad_and_other_raw_files_without_decoding_them() {
        let source=tempfile::tempdir().unwrap();
        for name in ["phase.JPG","phase.IIQ","hasselblad.3FR","legacy.CRW","leica.RWL","sony.SR2","gopro.GPR","other.txt"] { fs::write(source.path().join(name),b"not a real image").unwrap(); }
        let groups=scan(source.path()).unwrap();assert_eq!(groups.len(),6);
        let phase=groups.iter().find(|photo|photo.name=="phase").unwrap();assert_eq!(phase.jpg.len(),1);assert_eq!(phase.raw.len(),1);assert!(phase.raw[0].ends_with("phase.IIQ"));
        assert!(groups.iter().any(|photo|photo.raw.iter().any(|path|path.ends_with("hasselblad.3FR"))));
    }
    #[test]
    fn unpreviewable_raw_can_still_be_copied_with_its_original_name() {
        let source=tempfile::tempdir().unwrap();let target=tempfile::tempdir().unwrap();
        fs::write(source.path().join("camera.IIQ"),b"fake raw").unwrap();fs::create_dir(target.path().join("RAW")).unwrap();
        let photo=scan(source.path()).unwrap().remove(0);assert!(raw_preview(&photo.raw[0]).is_err());
        let result=copy_photo(&photo,target.path()).unwrap();assert_eq!(result.copied,1);assert_eq!(fs::read(target.path().join("RAW/camera.IIQ")).unwrap(),b"fake raw");
    }

    #[test]
    fn recognizes_all_rawler_still_extensions_and_excludes_raw_video() {
        for ext in rawler::decoders::supported_extensions() {
            if *ext != "CRM" { assert!(is_raw_extension(ext), "missing {ext}");assert!(is_raw_extension(&ext.to_ascii_lowercase()), "missing lowercase {ext}"); }
        }
        for ext in ADDITIONAL_RAW_EXTENSIONS { assert!(is_raw_extension(ext)); }
        assert!(!is_raw_extension("CRM"));assert!(!is_raw_extension("TXT"));
    }

    #[test]
    fn unpreviewable_raw_can_be_moved_after_verified_copy() {
        let source=tempfile::tempdir().unwrap();let target=tempfile::tempdir().unwrap();
        fs::write(source.path().join("camera.3FR"),b"not decodable").unwrap();fs::create_dir(target.path().join("RAW")).unwrap();
        let photo=scan(source.path()).unwrap().remove(0);assert!(raw_preview(&photo.raw[0]).is_err());
        let result=move_photo(&photo,&[target.path().to_path_buf()]).unwrap();assert_eq!(result.removed.len(),1);
        assert_eq!(fs::read(target.path().join("RAW/camera.3FR")).unwrap(),b"not decodable");assert!(!source.path().join("camera.3FR").exists());
    }
    #[test]
    fn documented_raw_extension_count_matches_locked_decoder_version() {
        let mut formats=std::collections::BTreeSet::new();
        for ext in rawler::decoders::supported_extensions(){if *ext!="CRM"{formats.insert(ext.to_ascii_lowercase());}}
        for ext in ADDITIONAL_RAW_EXTENSIONS{formats.insert(ext.to_string());}
        assert_eq!(formats.len(),48,"更新 rawler 格式后请同步维护 README");
    }

    fn synthetic_tiff(tags: &[(u16,u32)], payload: &[u8]) -> Vec<u8> {
        let mut bytes=vec![b'I',b'I',42,0,8,0,0,0];bytes.extend_from_slice(&(tags.len() as u16).to_le_bytes());
        for (tag,value) in tags { bytes.extend_from_slice(&tag.to_le_bytes());bytes.extend_from_slice(&4u16.to_le_bytes());bytes.extend_from_slice(&1u32.to_le_bytes());bytes.extend_from_slice(&value.to_le_bytes()); }
        bytes.extend_from_slice(&0u32.to_le_bytes());bytes.extend_from_slice(payload);bytes
    }
    #[test]
    fn raw_preview_extracts_3fr_jpeg_and_preserves_orientation() {
        use image::{ImageDecoder,ImageEncoder};use base64::Engine;
        let mut jpeg=Vec::new();image::codecs::jpeg::JpegEncoder::new(&mut jpeg).write_image(&[255,0,0,0,255,0],2,1,image::ExtendedColorType::Rgb8).unwrap();
        let tags=[(256,2),(257,1),(258,8),(259,7),(262,6),(273,0),(274,8),(277,3),(279,jpeg.len() as u32)];let mut tags=tags;tags[5].1=(8+2+tags.len()*12+4) as u32;
        let file=tempfile::tempdir().unwrap();let path=file.path().join("portrait.3fr");fs::write(&path,synthetic_tiff(&tags,&jpeg)).unwrap();
        let result=raw_preview(&path).unwrap();let bytes=base64::engine::general_purpose::STANDARD.decode(result.strip_prefix("data:image/jpeg;base64,").unwrap()).unwrap();
        let mut decoder=image::codecs::jpeg::JpegDecoder::new(std::io::Cursor::new(bytes)).unwrap();assert_eq!(decoder.orientation().unwrap().to_exif(),8);
    }
    #[test]
    fn raw_preview_extracts_uncompressed_iiq_rgb_thumbnail() {
        use base64::Engine;
        let rgb=vec![128u8;2*3*3];let tags=[(256,2),(257,3),(258,8),(259,1),(262,2),(273,0),(277,3),(279,rgb.len() as u32),(284,1)];let mut tags=tags;tags[5].1=(8+2+tags.len()*12+4) as u32;
        let file=tempfile::tempdir().unwrap();let path=file.path().join("photo.iiq");fs::write(&path,synthetic_tiff(&tags,&rgb)).unwrap();
        let result=raw_preview(&path).unwrap();let bytes=base64::engine::general_purpose::STANDARD.decode(result.strip_prefix("data:image/jpeg;base64,").unwrap()).unwrap();
        let image=image::load_from_memory(&bytes).unwrap();assert_eq!((image.width(),image.height()),(2,3));
    }

    #[test]
    fn cfa_sensor_data_is_not_mistaken_for_a_color_jpeg_preview() {
        use image::ImageEncoder;
        let mut jpeg=Vec::new();image::codecs::jpeg::JpegEncoder::new(&mut jpeg).write_image(&[127,127,127],1,1,image::ExtendedColorType::Rgb8).unwrap();
        let mut tags=[(256,1),(257,1),(258,16),(259,7),(262,32803),(273,0),(277,1),(279,jpeg.len() as u32)];tags[5].1=(8+2+tags.len()*12+4) as u32;
        let dir=tempfile::tempdir().unwrap();let path=dir.path().join("sensor.dng");fs::write(&path,synthetic_tiff(&tags,&jpeg)).unwrap();
        let source=rawler::rawsource::RawSource::new(&path).unwrap();assert!(root_tiff_preview(&source).is_none());
    }

    #[test]
    fn jpeg_preview_orientation_supports_all_exif_values_and_replaces_old_orientation() {
        use image::{ImageDecoder,ImageEncoder};
        let mut jpeg=Vec::new();image::codecs::jpeg::JpegEncoder::new(&mut jpeg).write_image(&[255,0,0,0,255,0],2,1,image::ExtendedColorType::Rgb8).unwrap();
        for value in 1..=8 {
            let encoded=jpeg_with_orientation(&jpeg,Some(value)).unwrap();
            let mut decoder=image::codecs::jpeg::JpegDecoder::new(std::io::Cursor::new(&encoded)).unwrap();assert_eq!(decoder.orientation().unwrap().to_exif(),value);
            let updated=jpeg_with_orientation(&encoded,Some(8)).unwrap();
            let mut decoder=image::codecs::jpeg::JpegDecoder::new(std::io::Cursor::new(&updated)).unwrap();assert_eq!(decoder.orientation().unwrap().to_exif(),8);
        }
        assert!(jpeg_with_orientation(&[0xff,0xd8,0xff,0xe1,0x00],Some(6)).is_none());
    }

    #[test]
    fn iiq_embedded_rgb_preview_also_produces_a_thumbnail() {
        use base64::Engine;
        let rgb=vec![128u8;2*3*3];let mut tags=[(256,2),(257,3),(258,8),(259,1),(262,2),(273,0),(277,3),(279,rgb.len() as u32),(284,1)];tags[5].1=(8+2+tags.len()*12+4) as u32;
        let dir=tempfile::tempdir().unwrap();let path=dir.path().join("photo.iiq");fs::write(&path,synthetic_tiff(&tags,&rgb)).unwrap();
        let data=thumbnail_preview(&path).unwrap();let bytes=base64::engine::general_purpose::STANDARD.decode(data.strip_prefix("data:image/jpeg;base64,").unwrap()).unwrap();
        let img=image::load_from_memory(&bytes).unwrap();assert_eq!((img.width(),img.height()),(2,3));
    }
    #[test]
    fn embedded_raw_thumbnail_applies_exif_orientation() {
        use image::ImageEncoder;
        let mut jpeg=Vec::new();image::codecs::jpeg::JpegEncoder::new(&mut jpeg).write_image(&[255,0,0,0,255,0],2,1,image::ExtendedColorType::Rgb8).unwrap();
        let mut tags=[(256,2),(257,1),(258,8),(259,7),(262,6),(273,0),(274,8),(277,3),(279,jpeg.len() as u32)];tags[5].1=(8+2+tags.len()*12+4) as u32;
        let dir=tempfile::tempdir().unwrap();let path=dir.path().join("portrait.3fr");fs::write(&path,synthetic_tiff(&tags,&jpeg)).unwrap();
        let data=embedded_raw_thumbnail(&path).unwrap();let img=image::load_from_memory(&data).unwrap();assert_eq!((img.width(),img.height()),(1,2));
    }

    #[test]
    fn raw_without_embedded_preview_reports_thumbnail_failure_without_full_decode() {
        let dir=tempfile::tempdir().unwrap();let path=dir.path().join("empty.iiq");
        fs::write(&path,synthetic_tiff(&[],&[])).unwrap();
        assert!(embedded_raw_thumbnail(&path).is_err());
    }

}
