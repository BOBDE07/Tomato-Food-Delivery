import { Restaurant } from "../models/restaurant.model.js";
import uploadOnCloudinary from "../utils/cloudinary.util.js";

const createEditRestaurant = async (req, res) => {
    try {
        const { name, city, state, address } = req.body;
        let image;
        if (req.file) {
            image = await uploadOnCloudinary(req.file.path);
        }

        let restaurant = await Restaurant.findOne({ owner: req.userId });
        if (!restaurant) {
            restaurant = await Restaurant.create({
                name,
                city,
                address,
                image,
                owner: req.userId
            })
        }
        else {
            restaurant = await Restaurant.findByIdAndUpdate(restaurant._id, {
                name,
                city,
                address,
                image,
                owner: req.userId
            } , { new : true })
        }

        await restaurant.populate("owner")

        return res.status(201).json(shop);

    } catch (error) {
        console.log(error);
        return res.status(500).json({
            success: false,
            message: "Error while creating restaurant.",
            error
        })
    }
}






export {
    createEditRestaurant
}

