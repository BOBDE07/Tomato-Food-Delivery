import { v2 as cloudinary } from "cloudinary";
import fs from 'fs' 

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME ,
    api_key : process.env.CLOUDINARY_API_KEY ,
    api_secret: process.env.CLOUDINARY_API_SECRET 
}) ; 


const uploadOnCloudinary = async (localFilePath) =>{
    try {
        if(!localFilePath) return null ; 

        // upload the file on cloudinary 
        const response = await cloudinary.uploader.upload(localFilePath, {
            resource_type: "auto"  
        } )

        // file has been uploaded successfully 
        // console.log("file is uploaded on cloudinary.", response.url ) ; 
        fs.unlinkSync(localFilePath) // remove the locally saved temparary file after successful upload   fs.
        return response ;
        
    } catch (error) {
        fs.unlinkSync(localFilePath)  // remove the locally saved temparary file as the upload operation failed
        return null 
    }
}

export const deleteFromCloudinary = async (publicId) => {
    if (!publicId) return null;

    return await cloudinary.uploader.destroy(publicId);
};

export default uploadOnCloudinary ;

// import 'dotenv/config'
// import { v2 as cloudinary } from "cloudinary";
// import fs from "fs";

// cloudinary.config({
//     cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
//     api_key: process.env.CLOUDINARY_API_KEY,
//     api_secret: process.env.CLOUDINARY_API_SECRET,
//     debug: true ,
// });

// const uploadOnCloudinary = async (localFilePath) => {
//     try {
//         if (!localFilePath) return null;

//         const response = await cloudinary.uploader.upload(localFilePath, {
//             resource_type: "auto",
//         });

//         if (fs.existsSync(localFilePath)) {
//             fs.unlinkSync(localFilePath);
//         }

//         return response;
//     } catch (error) {
//         // console.error("CLOUDINARY UPLOAD ERROR:", error);
//         console.dir(error, { depth: null });

//         console.log("ERROR MESSAGE:", error.message);
//         console.log("HTTP CODE:", error.http_code);
//         console.log("ERROR RESPONSE:", error.response);
//         console.log(
//             "RESPONSE HEADERS:",
//             error.response?.headers
//         );
//         if (localFilePath && fs.existsSync(localFilePath)) {
//             fs.unlinkSync(localFilePath);
//         }
//         return null;
//     } finally {
//         try {
//             if (fs.existsSync(localFilePath)) {
//                 await fs.promises.unlink(localFilePath);
//             }
//         } catch (cleanupError) {
//             console.error("TEMP FILE CLEANUP ERROR:", cleanupError);
//         }
//     }
// };

// export const deleteFromCloudinary = async (publicId) => {
//     if (!publicId) return null;

//     return await cloudinary.uploader.destroy(publicId);
// };

// export default uploadOnCloudinary;