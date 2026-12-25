from PIL import Image, ImageOps


MODEL_ID = "mattmdjaga/segformer_b2_clothes"
OUTPUT_SIZE = (300, 400)
GARMENT_SIZE = (270, 360)
UPPER_CLOTHING_LABEL = 4
LONG_TOP_CATEGORIES = {"Kurtas", "Tunics"}


class CatalogCutoutGenerator:
    def __init__(self):
        try:
            import torch
            from transformers import AutoImageProcessor, SegformerForSemanticSegmentation
        except ImportError as error:
            raise RuntimeError(
                "Catalog cutout imports require the training dependencies. "
                "Install backend/requirements-training.txt in the active environment."
            ) from error

        self.torch = torch
        self.processor = AutoImageProcessor.from_pretrained(MODEL_ID)
        self.model = SegformerForSemanticSegmentation.from_pretrained(MODEL_ID).eval()
        if self.model.config.id2label.get(UPPER_CLOTHING_LABEL) != "Upper-clothes":
            raise ValueError(f"{MODEL_ID} does not provide the expected upper-clothing label.")

    def create(self, image, category):
        image = ImageOps.exif_transpose(image).convert("RGB")
        inputs = self.processor(images=image, return_tensors="pt")
        with self.torch.inference_mode():
            logits = self.model(**inputs).logits
            logits = self.torch.nn.functional.interpolate(
                logits,
                size=(image.height, image.width),
                mode="bilinear",
                align_corners=False,
            )[0]
            probabilities = logits.softmax(dim=0)
            garment_labels = [UPPER_CLOTHING_LABEL]
            if category in LONG_TOP_CATEGORIES:
                garment_labels.append(7)
            predicted_labels = probabilities.argmax(dim=0)
            upper_clothing = self.torch.isin(
                predicted_labels,
                self.torch.tensor(garment_labels),
            )
            if not upper_clothing.any():
                raise ValueError("The image contains no confidently segmented upper-body garment.")
            alpha = (
                probabilities[garment_labels].sum(dim=0) * upper_clothing
            ).mul(255).byte().cpu().numpy()

        cutout = image.convert("RGBA")
        cutout.putalpha(Image.fromarray(alpha))
        bounds = cutout.getchannel("A").getbbox()
        if bounds is None:
            raise ValueError("The upper-body garment mask is empty.")
        garment = cutout.crop(bounds)
        scale = min(
            GARMENT_SIZE[0] / garment.width,
            GARMENT_SIZE[1] / garment.height,
        )
        size = (
            max(1, round(garment.width * scale)),
            max(1, round(garment.height * scale)),
        )
        garment = garment.convert("RGBa").resize(
            size,
            Image.Resampling.LANCZOS,
        ).convert("RGBA")
        result = Image.new("RGBA", OUTPUT_SIZE, (0, 0, 0, 0))
        result.alpha_composite(
            garment,
            ((OUTPUT_SIZE[0] - size[0]) // 2, (OUTPUT_SIZE[1] - size[1]) // 2),
        )
        return result
