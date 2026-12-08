import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {isTextInput} from '../interaction.mjs';
test('only text editing fields keep the context menu',()=>{
 assert.equal(isTextInput({tagName:'INPUT',type:'text'}),true);
 assert.equal(isTextInput({tagName:'TEXTAREA'}),true);
 assert.equal(isTextInput({tagName:'INPUT',type:'checkbox'}),false);
 assert.equal(isTextInput({tagName:'DIV'}),false);
 assert.equal(isTextInput(null),false);
});
