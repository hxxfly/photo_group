import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {photoFileNames} from '../photo-display.mjs';
test('shows complete original filenames and extensions for each paired photo file',()=>{
 assert.deepEqual(photoFileNames({jpg:['/a/DSC_1234.JPG'],raw:['/a/DSC_1234.IIQ','/a/DSC_1234.3FR']}),['DSC_1234.JPG','DSC_1234.IIQ','DSC_1234.3FR']);
 assert.deepEqual(photoFileNames({jpg:[],raw:['C:\\照片\\完整文件名.3FR']}),['完整文件名.3FR']);
});
