import { aggregateUploadProgress, type ProgressItem } from './upload-progress';
const item = (input: Partial<ProgressItem>): ProgressItem => ({ id:'a',batchId:'batch',bytes:100,progress:0,active:true,attention:false,...input });
it('weights progress by bytes and includes finished members of the same batch', () => {
  expect(aggregateUploadProgress([item({bytes:900,progress:1,active:false}),item({id:'b',bytes:100,progress:0})]).percent).toBe(90);
});
it('excludes historical completed batches and keeps paused work available', () => {
  const state = aggregateUploadProgress([item({active:false,completedAt:1,batchId:'old'}),item({active:false,attention:true,progress:0.4})],10000);
  expect(state).toMatchObject({visible:true,count:1,attention:true,percent:40});
});
it('briefly shows completion then hides it and clamps invalid progress', () => {
  expect(aggregateUploadProgress([item({active:false,progress:2,completedAt:100})],200).percent).toBe(100);
  expect(aggregateUploadProgress([item({active:false,progress:1,completedAt:100})],9000).visible).toBe(false);
  expect(aggregateUploadProgress([]).visible).toBe(false);
});
