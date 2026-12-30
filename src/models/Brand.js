import mongoose from 'mongoose';
const schema = new mongoose.Schema({name:{type:String,required:true,trim:true,maxlength:100},slug:{type:String,required:true,unique:true},active:{type:Boolean,default:false},logo:{type:String,default:''}},{timestamps:true});
export default mongoose.model('Brand',schema);
