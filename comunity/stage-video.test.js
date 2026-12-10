'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {config,validateMp4}=require('./stage-video');
test('video disabled unless explicit enable, credentials and positive authorized tariff',()=>{
 assert.equal(config({GEMINI_API_KEY:'test'}).enabled,false);
 assert.equal(config({GEMINI_API_KEY:'test',VSP_VIDEO_ENABLED:'true',VSP_VIDEO_CREDIT_COST:'0'}).enabled,false);
 assert.equal(config({GEMINI_API_KEY:'test',VSP_VIDEO_ENABLED:'true',VSP_VIDEO_CREDIT_COST:'3'}).enabled,true);
});
test('reject invalid media before credit settlement',async()=>{assert.equal(await validateMp4('AAAA'),false);assert.equal(await validateMp4('not base64!'),false);});
